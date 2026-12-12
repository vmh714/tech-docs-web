# Ownership, Borrowing & Slices

## 1. Bản chất Memory-Safety Không Cần Garbage Collector

C/C++ giao quyền giải phóng bộ nhớ cho lập trình viên (`free`/`delete` hoặc RAII), dẫn đến hai nhóm lỗi chí mạng:
- **Temporal Memory Safety Errors**: Use-After-Free (UAF), Double Free, Dangling Pointer.
- **Spatial Memory Safety Errors**: Buffer Overflow, Out-of-Bounds Read/Write.

Java/Go dùng Garbage Collector (GC) ở runtime, gây pause bất định (không chấp nhận được trong Hard Real-Time / RTOS / ISR). Rust giải quyết triệt để cả hai nhóm lỗi **tại compile-time** thông qua **Ownership System** và **Borrow Checker**.

---

## 2. Ba Quy tắc Ownership & Move Semantics

### 2.1 Quy tắc Cốt lõi

1. Mỗi giá trị (value) trong Rust có duy nhất một biến làm **chủ sở hữu (owner)**.
2. Tại một thời điểm, chỉ có **đúng 1 owner**.
3. Khi owner ra khỏi scope (`}`), giá trị bị thu hồi tự động qua `Drop::drop()` (tương đương Destructor trong C++ RAII).

### 2.2 Stack vs Heap & Destructive Move vs C++ `std::move`

Xét `String` (cấu trúc gồm 3 word trên Stack: `ptr`, `len`, `capacity`; buffer thực tế nằm trên Heap):

:::diagram{id="string-stack-heap-move" title="Bố cục bộ nhớ String trên Stack/Heap và Destructive Move"}
:::

Khi thực hiện `let s2 = s1;`:
- **Trong C++**: Copy constructor sao chép sâu buffer trên Heap, hoặc `std::move(s1)` chuyển con trỏ sang `s2` nhưng **`s1` vẫn truy cập được** (moved-from state — nguồn gốc nhiều bug âm thầm).
- **Trong Rust (Destructive Move)**: Chỉ copy 3 word `(ptr, len, cap)` trên Stack sang `s2` (chi phí $O(1)$ như `memcpy` 24 bytes trên 64-bit) và **compiler vô hiệu hóa `s1` ngay lập tức**. Mọi truy cập tới `s1` sau đó đều bị từ chối lúc biên dịch, loại bỏ hoàn toàn **Double Free** và **Use-After-Move**.

```rust
fn ownership_transfer()
{
    let s1 = String::from("STM32F4");
    let s2 = s1; // Ownership chuyển từ s1 -> s2 (Move)
    // println!("{}", s1); // LỖI BIÊN DỊCH: borrow of moved value: `s1`
    println!("{}", s2);    // Hợp lệ; khi s2 ra khỏi scope, heap được free đúng 1 lần
}
```

### 2.3 `Move` vs `Copy` Trait

- Các kiểu chỉ nằm trên Stack (không sở hữu tài nguyên ngoài như heap/fd/socket) và implement trait `Copy` (`i32`, `u8`, `bool`, `f64`, `&T`, `[u8; 16]`) sẽ **tự động sao chép bit-wise** thay vì Move khi gán hoặc truyền vào hàm.
- Bất kỳ kiểu nào implement `Drop` đều **không thể** implement `Copy`.
- Để sao chép sâu dữ liệu Heap, phải gọi tường minh `.clone()`.

---

## 3. References & Borrowing (Tham chiếu Mượn)

Thay vì chuyển quyền sở hữu liên tục qua tham số hàm rồi trả ngược lại, Rust sử dụng **References** (mượn quyền truy cập tạm thời, **không sở hữu**, không gọi `drop` khi hết scope).

### 3.1 Quy tắc Vàng: Aliasing XOR Mutability

Tại bất kỳ thời điểm nào trên một vùng dữ liệu, compiler chỉ cho phép **một trong hai trạng thái**:
1. **Nhiều Immutable References (`&T`)**: Cho phép đọc đồng thời (Multiple Readers).
2. **Duy nhất 1 Mutable Reference (`&mut T`)**: Độc quyền ghi (Single Writer), nghiêm cấm tồn tại bất kỳ `&T` hay `&mut T` nào khác song song.

> [!IMPORTANT] Ý nghĩa Hệ thống của Aliasing XOR Mutability
> Quy tắc này loại bỏ đồng thời:
> - **Iterator Invalidation** trên single-thread (ví dụ vừa giữ tham chiếu phần tử trong `Vec`, vừa gọi `vec.push()` làm reallocate heap).
> - **Data Race** trên multi-thread (Data Race chỉ xảy ra khi có $\ge 2$ luồng cùng trỏ vào một ô nhớ, ít nhất 1 luồng ghi, và không đồng bộ).
> - Cho phép compiler thực hiện các tối ưu hóa tương đương từ khóa `restrict` trong C một cách an toàn tuyệt đối.

### 3.2 Non-Lexical Lifetimes (NLL)

Lifetime của một reference kết thúc tại **lần sử dụng cuối cùng** của reference đó, không phải tại dấu `}` cuối scope:

```rust
fn nll_example()
{
    let mut rx_count: u32 = 10;

    let r1 = &rx_count;
    let r2 = &rx_count;
    println!("{} {}", r1, r2);
    // r1 và r2 không còn được dùng sau dòng trên -> borrow kết thúc tại đây

    let r3 = &mut rx_count; // Hợp lệ vì r1, r2 đã hết vùng hoạt động (NLL)
    *r3 += 1;
}
```

### 3.3 Chặn Dangling Reference tại Compile-Time

```rust
// LỖI BIÊN DỊCH: missing lifetime specifier / returns a reference to data owned by current function
// fn dangle() -> &String
// {
//     let s = String::from("hello");
//     &s // s bị drop khi hàm kết thúc -> &s trỏ vào vùng stack đã giải phóng
// }
```

---

## 4. Slice Types (`&[T]` & `&str`): An toàn Buffer Liên tục

Trong C/Embedded, hàm xử lý frame truyền thông thường có chữ ký:
`int parse_frame(const uint8_t *buf, size_t len);` — dễ sai lệch `len` hoặc trỏ nhầm vùng nhớ.

Rust gộp con trỏ và độ dài thành một **Fat Pointer (2 machine words)** gọi là **Slice**:

:::diagram{id="slice-fat-pointer-buffer" title="Cấu trúc Fat Pointer Slice &[u8] trỏ tới Buffer liên tục"}
:::

### 4.1 Ứng dụng Xử lý Buffer Không Copy (Zero-Copy)

```rust
fn parse_uart_header(frame: &[u8]) -> Option<(u8, &[u8])>
{
    if frame.len() < 2
    {
        return None;
    }
    let msg_id = frame[0];
    let payload = &frame[1..]; // Slice trỏ trực tiếp vào phần còn lại, 0 byte copy
    Some((msg_id, payload))
}

fn slice_demo()
{
    let rx_dma_buffer: [u8; 64] = [0x10; 64];
    // Array tự động coerce sang slice &[u8]
    if let Some((id, data)) = parse_uart_header(&rx_dma_buffer[0..12])
    {
        println!("ID={:#X}, payload_len={}", id, data.len());
    }
}
```

- **`&str` (String Slice)**: Thực chất là `&[u8]` kèm bất biến (invariant) do type system bảo đảm luôn là chuỗi **UTF-8 hợp lệ**.
- **Mutable Slice (`&mut [T]`)**: Cho phép ghi trực tiếp vào buffer (như DMA TX buffer) hoặc tách làm 2 nửa không giao nhau qua `buf.split_at_mut(mid)` để xử lý song song an toàn mà không vi phạm quy tắc borrowing.
