import html
import os
import re
import unicodedata


CPP_KEYWORDS = (
    "alignas|alignof|auto|bool|break|case|catch|class|concept|const|constexpr|"
    "consteval|constinit|continue|decltype|default|delete|do|double|dynamic_cast|"
    "else|enum|explicit|export|extern|false|float|for|friend|goto|if|inline|int|"
    "long|mutable|namespace|new|noexcept|nullptr|operator|override|private|protected|"
    "public|register|reinterpret_cast|requires|return|short|signed|sizeof|static|"
    "static_assert|static_cast|struct|switch|template|this|thread_local|throw|"
    "true|try|typedef|typeid|typename|union|unsigned|using|virtual|void|volatile|"
    "wchar_t|while"
)

CPP_TYPES = (
    r"std::[a-zA-Z0-9_:]+|uint8_t|uint16_t|uint32_t|uint64_t|"
    r"int8_t|int16_t|int32_t|int64_t|size_t|ssize_t|intptr_t|uintptr_t"
)

BASH_COMMANDS = (
    "sudo|apt|apt-get|git|make|cmake|ninja|gcc|g\\+\\+|clang|clang\\+\\+|ls|cd|"
    "pwd|mkdir|rm|cp|mv|chmod|chown|cat|grep|find|sed|awk|tar|ssh|gdb|valgrind|"
    "strace|systemctl|dmesg|uname|echo|export|source|python|pip"
)

RUST_KEYWORDS = (
    "as|async|await|break|const|continue|crate|dyn|else|enum|extern|false|fn|"
    "for|if|impl|in|let|loop|match|mod|move|mut|pub|ref|return|self|Self|"
    "static|struct|super|trait|true|type|unsafe|use|where|while"
)

RUST_TYPES = (
    r"i8|i16|i32|i64|i128|isize|u8|u16|u32|u64|u128|usize|f32|f64|bool|char|str|"
    r"String|Vec|Option|Result|Box|Rc|Arc|Mutex|RwLock"
)

PYTHON_KEYWORDS = (
    "False|None|True|and|as|assert|async|await|break|class|continue|def|del|"
    "elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|"
    "not|or|pass|raise|return|try|while|with|yield"
)


def slugify(text):
    value = text.lower().strip()
    value = re.sub(r"\s+", "-", value)
    kept = []
    for ch in value:
        if ch == "-" or ch == "_" or ch.isalnum():
            kept.append(ch)
        else:
            cat = unicodedata.category(ch)
            if cat.startswith("M"):
                kept.append(ch)
    cleaned = "".join(kept)
    cleaned = re.sub(r"\-\-+", "-", cleaned).strip("-")
    return cleaned or "section"


def strip_yaml_frontmatter(md_text):
    if not md_text:
        return ""
    return re.sub(r"\A---\s*\r?\n.*?\r?\n---\s*(?:\r?\n|$)", "", md_text, count=1, flags=re.DOTALL)


def estimate_read_stats(plain_text):
    stripped = strip_yaml_frontmatter(plain_text or "").strip()
    if not stripped:
        return 0, 1
    words = len(stripped.split())
    minutes = max(1, (words + 179) // 180)
    return words, minutes


def _apply_token_rules(code, rules):
    if not code:
        return ""
    s = html.escape(code, quote=False)
    tokens = []

    def save(cls, content):
        idx = len(tokens)
        tokens.append(f'<span class="{cls}">{content}</span>')
        return f"___TOK_{idx}___"

    for pattern, cls, flags in rules:
        s = re.sub(pattern, lambda m, c=cls: save(c, m.group(0)), s, flags=flags)

    for idx, tok_html in enumerate(tokens):
        s = s.replace(f"___TOK_{idx}___", tok_html)
    return s


def highlight_code(code, lang):
    lang_norm = (lang or "").lower().strip()
    if lang_norm in ("cpp", "c++", "c", "h", "hpp"):
        rules = [
            (r"//[^\n]*|/\*[\s\S]*?\*/", "tok-comment", 0),
            (r"&quot;.*?&quot;|'(\\.|[^\\'])*?'", "tok-string", 0),
            (r"#{1,2}\s*[a-zA-Z_]+[^\n]*", "tok-preproc", 0),
            (r"\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:f|u|l|ul|ll)?)\b", "tok-num", re.IGNORECASE),
            (rf"\b({CPP_KEYWORDS})\b", "tok-kw", 0),
            (rf"\b({CPP_TYPES})\b", "tok-type", 0),
        ]
        return _apply_token_rules(code, rules), "C++"

    if lang_norm in ("bash", "sh", "shell", "zsh", "powershell", "ps1"):
        rules = [
            (r"#[^\n]*", "tok-comment", 0),
            (r"&quot;.*?&quot;|'.*?'", "tok-string", 0),
            (rf"\b({BASH_COMMANDS})\b", "tok-kw", 0),
            (r"(\s-[a-zA-Z0-9_\-]+|\s--[a-zA-Z0-9_\-]+)", "tok-type", 0),
        ]
        return _apply_token_rules(code, rules), "BASH"

    if lang_norm in ("rust", "rs"):
        rules = [
            (r"//[^\n]*|/\*[\s\S]*?\*/", "tok-comment", 0),
            (r"&quot;.*?&quot;", "tok-string", 0),
            (r"#\[[^\]]*\]", "tok-preproc", 0),
            (r"\b(0x[0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?)\b", "tok-num", 0),
            (rf"\b({RUST_KEYWORDS})\b", "tok-kw", 0),
            (rf"\b({RUST_TYPES})\b", "tok-type", 0),
        ]
        return _apply_token_rules(code, rules), "RUST"

    if lang_norm in ("python", "py"):
        rules = [
            (r"#[^\n]*", "tok-comment", 0),
            (r"&quot;.*?&quot;|'.*?'", "tok-string", 0),
            (r"\b\d+(?:\.\d+)?\b", "tok-num", 0),
            (rf"\b({PYTHON_KEYWORDS})\b", "tok-kw", 0),
        ]
        return _apply_token_rules(code, rules), "PYTHON"

    return None, None


def render_inline(text, valid_doc_stems=None):
    if not text:
        return ""
    s = html.escape(text, quote=True)

    def _format_doc_ref(stem, display_label):
        clean_label = display_label[:-3] if display_label.lower().endswith(".md") else display_label
        if valid_doc_stems is not None and stem.lower() not in valid_doc_stems:
            return f'<span class="doc-missing-badge" title="Chưa có tệp chương này">⏳ {clean_label}</span>'
        target_href = f"{stem}.html"
        return (
            f'<a href="{html.escape(target_href, quote=True)}" '
            f'data-internal-doc="{html.escape(stem, quote=True)}" '
            f'class="doc-internal-link">📄 {clean_label}</a>'
        )

    def _replace_md_link(m):
        label = m.group(1)
        url = m.group(2)
        lower_url = url.lower()
        if url.startswith("#"):
            return f'<a href="{url}" class="doc-anchor-link">{label}</a>'
        if not lower_url.startswith(("http://", "https://")) and lower_url.endswith((".md", ".html", ".htm")):
            stem = url.split("/")[-1].rsplit(".", 1)[0]
            return _format_doc_ref(stem, label)
        return f'<a href="{url}" target="_blank" rel="noopener noreferrer">{label}</a>'

    s = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", _replace_md_link, s)

    def _replace_wikilink(m):
        raw_inner = m.group(1)
        if "|" in raw_inner:
            target, alias = raw_inner.split("|", 1)
        else:
            target, alias = raw_inner, ""
        stem = target.strip().split("#", 1)[0].strip()
        if stem.lower().endswith(".md"):
            stem = stem[:-3]
        display = alias.strip() if alias.strip() else stem.replace("_", " ")
        if valid_doc_stems is not None and stem.lower() in valid_doc_stems:
            return _format_doc_ref(stem, display)
        return display

    s = re.sub(r"\[\[([^\]]+)\]\]", _replace_wikilink, s)

    def _replace_bare_md(m):
        fn = m.group(1)
        stem = fn[:-3]
        return _format_doc_ref(stem, stem)

    s = re.sub(r"\b(ch\d+[a-z]?_[a-zA-Z0-9_\-]+\.md)\b", _replace_bare_md, s)
    s = re.sub(r"\b(\d{2}[a-z]?_[a-zA-Z0-9_\-]+\.md)\b", _replace_bare_md, s)

    s = re.sub(r"`([^`]+)`", r'<code class="inline-code">\1</code>', s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"__([^_]+)__", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", s)
    s = re.sub(r"\$(O\([^)]*\))\$", r'<span class="complexity-badge">\1</span>', s)

    s = re.sub(r"\s*--&gt;\s*", " ➔ ", s)
    s = re.sub(r"\s*-&gt;\s*", " ➔ ", s)
    s = re.sub(r"\s*==&gt;\s*", " ➔ ", s)
    s = re.sub(r"\s*=&gt;\s*", " ➔ ", s)
    return s


def render_markdown_body(md_text, valid_doc_stems=None):
    md_text = strip_yaml_frontmatter(md_text)
    if not md_text:
        return "", False

    lines = md_text.replace("\r\n", "\n").split("\n")
    output = []
    headings = []
    has_mermaid = False
    snippet_counter = 0

    in_ul = False
    in_ol = False
    in_code_block = False
    code_lang = ""
    code_lines = []

    in_table = False
    table_rows = []
    table_sep_re = re.compile(r"^\|[\s:\-\|]+\|$")

    in_callout = False
    callout_type = ""
    callout_lines = []

    def close_lists():
        nonlocal in_ul, in_ol
        if in_ul:
            output.append("</ul>")
            in_ul = False
        if in_ol:
            output.append("</ol>")
            in_ol = False

    def flush_table():
        nonlocal in_table, table_rows
        if not in_table or not table_rows:
            in_table = False
            table_rows = []
            return

        parts = ['<div class="table-wrapper"><table class="md-table">']
        has_header = len(table_rows) >= 2 and bool(table_sep_re.match(table_rows[1]))
        if has_header:
            header_cells = [c.strip() for c in table_rows[0].split("|")][1:-1]
            parts.append("<thead><tr>")
            for cell in header_cells:
                parts.append(f"<th>{render_inline(cell, valid_doc_stems)}</th>")
            parts.append("</tr></thead><tbody>")
            body_rows = table_rows[2:]
        else:
            parts.append("<tbody>")
            body_rows = table_rows

        for row in body_rows:
            if table_sep_re.match(row):
                continue
            cells = [c.strip() for c in row.split("|")][1:-1]
            if cells:
                parts.append("<tr>")
                for cell in cells:
                    parts.append(f"<td>{render_inline(cell, valid_doc_stems)}</td>")
                parts.append("</tr>")
        parts.append("</tbody></table></div>")
        output.append("".join(parts))
        in_table = False
        table_rows = []

    def flush_callout():
        nonlocal in_callout, callout_type, callout_lines
        if not in_callout:
            return
        title_map = {
            "note": "GHI CHÚ / NOTE",
            "info": "THÔNG TIN / INFO",
            "important": "ĐIỂM NEO TƯ DUY / IMPORTANT",
            "caution": "CẢNH BÁO BẪY / CAUTION",
            "warning": "CẢNH BÁO / WARNING",
            "tip": "MẸO THỰC CHIẾN / TIP",
        }
        icon_map = {
            "note": "ℹ️",
            "info": "ℹ️",
            "important": "⭐",
            "caution": "⚠️",
            "warning": "🚨",
            "tip": "💡",
        }
        title_text = title_map.get(callout_type, callout_type.upper())
        icon = icon_map.get(callout_type, "📌")
        rendered_body = "".join(f"<p>{render_inline(line, valid_doc_stems)}</p>" for line in callout_lines)
        output.append(
            f'<div class="callout-box callout-{callout_type}">'
            f'<div class="callout-header">{icon} {title_text}</div>'
            f'<div class="callout-content">{rendered_body}</div>'
            f"</div>"
        )
        in_callout = False
        callout_type = ""
        callout_lines = []

    def flush_code_block():
        nonlocal in_code_block, code_lang, code_lines, snippet_counter, has_mermaid
        if not in_code_block:
            return
        in_code_block = False
        code_content = "\n".join(code_lines)
        snippet_counter += 1
        snippet_id = f"code-snip-{snippet_counter}"

        if code_lang == "mermaid" or code_lang.startswith("mermaid"):
            has_mermaid = True
            output.append(
                f'<div class="mermaid-card" id="card-{snippet_id}">'
                f'<div class="mermaid-card-header">'
                f'<div class="mermaid-header-left">'
                f'<span class="editor-dot dot-red"></span>'
                f'<span class="editor-dot dot-yellow"></span>'
                f'<span class="editor-dot dot-green"></span>'
                f'<span class="mermaid-lang-badge">📊 MERMAID</span>'
                f"</div>"
                f'<div class="mermaid-header-actions">'
                f'<button class="btn-mermaid-toggle" onclick="toggleMermaidSource(\'{snippet_id}\', this)">Mã nguồn</button>'
                f'<button class="btn-copy-code" onclick="copyCode(\'{snippet_id}\', this)">'
                f'<span class="btn-copy-icon">📋</span><span class="btn-copy-text">Sao chép</span>'
                f"</button></div></div>"
                f'<div class="mermaid-body">'
                f'<div class="mermaid-viewport" id="viewport-{snippet_id}">'
                f'<div class="mermaid-render-target" id="render-{snippet_id}" data-snippet-id="{snippet_id}">'
                f'<div class="mermaid-loading"><span class="mermaid-spinner"></span><span>Đang dựng sơ đồ...</span></div>'
                f"</div></div>"
                f'<div class="mermaid-source-wrapper" id="source-{snippet_id}" style="display: none;">'
                f'<pre class="ascii-art"><code id="{snippet_id}">{html.escape(code_content, quote=False)}</code></pre>'
                f"</div></div></div>"
            )
        else:
            highlighted, lang_badge = highlight_code(code_content, code_lang)
            if highlighted is not None:
                output.append(
                    f'<div class="code-editor-card">'
                    f'<div class="code-editor-header">'
                    f'<div class="code-header-left">'
                    f'<span class="editor-dot dot-red"></span>'
                    f'<span class="editor-dot dot-yellow"></span>'
                    f'<span class="editor-dot dot-green"></span>'
                    f'<span class="code-lang-badge">{lang_badge}</span>'
                    f"</div>"
                    f'<button class="btn-copy-code" onclick="copyCode(\'{snippet_id}\', this)">'
                    f'<span class="btn-copy-icon">📋</span><span class="btn-copy-text">Sao chép</span>'
                    f"</button></div>"
                    f'<pre><code id="{snippet_id}">{highlighted}</code></pre>'
                    f"</div>"
                )
            else:
                output.append(
                    f'<div class="ascii-diagram-card">'
                    f'<div class="ascii-diagram-header">'
                    f'<div class="ascii-header-left">'
                    f'<span class="editor-dot dot-red"></span>'
                    f'<span class="editor-dot dot-yellow"></span>'
                    f'<span class="editor-dot dot-green"></span>'
                    f'<span class="ascii-lang-badge">📐 SƠ ĐỒ / TOPOLOGY</span>'
                    f"</div>"
                    f'<button class="btn-copy-code" onclick="copyCode(\'{snippet_id}\', this)">'
                    f'<span class="btn-copy-icon">📋</span><span class="btn-copy-text">Sao chép</span>'
                    f"</button></div>"
                    f'<pre class="ascii-art"><code id="{snippet_id}">{html.escape(code_content, quote=False)}</code></pre>'
                    f"</div>"
                )

        code_lines = []
        code_lang = ""

    heading_recovery_re = re.compile(
        r"^#{1,4}\s+(Chương|\d+(?:\.\d+)*\s+|[A-ZÀ-Ỵ]|\*\*|\$|#\s+)", re.IGNORECASE
    )
    preproc_re = re.compile(r"^##\s+(include|define|pragma|ifdef|ifndef|endif|if|elif|else)", re.IGNORECASE)
    callout_re = re.compile(r"^>\s*\[!(NOTE|INFO|IMPORTANT|CAUTION|WARNING|TIP)\]\s*(.*)$", re.IGNORECASE)

    for idx_line, line in enumerate(lines):
        trimmed = line.strip()

        if trimmed.startswith("```"):
            close_lists()
            flush_table()
            flush_callout()
            if not in_code_block:
                in_code_block = True
                code_lang = trimmed[3:].strip().lower()
                code_lines = []
            else:
                flush_code_block()
            continue

        if in_code_block:
            is_doc_heading = (not code_lang) and bool(heading_recovery_re.match(trimmed) and not preproc_re.match(trimmed))
            is_callout_line = (not code_lang) and bool(callout_re.match(trimmed))
            if is_doc_heading or is_callout_line:
                flush_code_block()
            else:
                code_lines.append(line)
                continue

        cm = callout_re.match(trimmed)
        if cm:
            close_lists()
            flush_table()
            flush_callout()
            in_callout = True
            callout_type = cm.group(1).lower()
            callout_lines = []
            if cm.group(2).strip():
                callout_lines.append(cm.group(2).strip())
            continue

        if in_callout:
            if trimmed.startswith(">"):
                callout_lines.append(trimmed[1:].strip())
                continue
            flush_callout()

        if trimmed.startswith("|") and trimmed.count("|") >= 2:
            close_lists()
            in_table = True
            row_str = trimmed if trimmed.endswith("|") else (trimmed + "|")
            table_rows.append(row_str)
            continue
        elif in_table:
            if not trimmed:
                # Look ahead: keep table intact if next non-empty line continues data rows without a new header separator
                next_non_empty = None
                after_next = None
                for k in range(idx_line + 1, len(lines)):
                    cand = lines[k].strip()
                    if cand:
                        if next_non_empty is None:
                            next_non_empty = cand
                        else:
                            after_next = cand
                            break
                if next_non_empty and next_non_empty.startswith("|") and next_non_empty.count("|") >= 2:
                    if not (after_next and table_sep_re.match(after_next)):
                        continue
            flush_table()

        if not trimmed:
            close_lists()
            continue

        hm = re.match(r"^(#{1,4})\s+(.*)$", trimmed)
        if hm:
            close_lists()
            level = len(hm.group(1))
            raw_title = hm.group(2).strip()
            custom_id = None
            span_m = re.match(r'^<span\s+id=["\']([^"\']+)["\']\s*>(.*?)</span>$', raw_title, re.IGNORECASE)
            if span_m:
                custom_id = span_m.group(1).strip()
                raw_title = span_m.group(2).strip()
            else:
                raw_title = re.sub(r'</?span(?:\s+[^>]*)?>', '', raw_title, flags=re.IGNORECASE).strip()
            clean_title = raw_title.replace("*", "").strip()
            sec_id = custom_id or f"sec-{slugify(clean_title)}-{len(headings) + 1}"
            headings.append({"level": level, "title": clean_title, "id": sec_id})
            output.append(f'<h{level} id="{html.escape(sec_id, quote=True)}">{render_inline(clean_title, valid_doc_stems)}</h{level}>')
            continue

        if trimmed in ("---", "***", "___"):
            close_lists()
            output.append("<hr>")
            continue

        if trimmed.startswith(">"):
            close_lists()
            output.append(f'<blockquote class="md-quote">{render_inline(trimmed[1:].strip(), valid_doc_stems)}</blockquote>')
            continue

        bm = re.match(r"^[-*]\s+(.*)$", trimmed)
        if bm:
            if in_ol:
                output.append("</ol>")
                in_ol = False
            if not in_ul:
                output.append('<ul class="md-list">')
                in_ul = True
            output.append(f"<li>{render_inline(bm.group(1), valid_doc_stems)}</li>")
            continue

        nm = re.match(r"^(\d+)\.\s+(.*)$", trimmed)
        if nm:
            if in_ul:
                output.append("</ul>")
                in_ul = False
            if not in_ol:
                output.append('<ol class="md-ol">')
                in_ol = True
            output.append(f"<li>{render_inline(nm.group(2), valid_doc_stems)}</li>")
            continue

        close_lists()
        output.append(f"<p>{render_inline(trimmed, valid_doc_stems)}</p>")

    close_lists()
    flush_table()
    flush_callout()
    flush_code_block()
    return "\n".join(output), has_mermaid


def _extract_grid_badge(item, seq_num):
    fn = item["file"].replace("\\", "/").lower()
    base = os.path.basename(fn)
    if base in ("index.html", "index.htm", "index.md", "_index.html"):
        return "Mục Lục", True
    if "learn_summary" in base:
        return "Tổng Quan", True
    if "frontmatter" in base:
        return "Lời Tựa", True
    m = re.search(r"ch(\d+)([a-z]?)", base)
    if m:
        return m.group(1).zfill(2) + m.group(2), False
    m_dec = re.match(r"^(\d+\.\d+)_", base)
    if m_dec:
        return m_dec.group(1), False
    m_num = re.match(r"^(\d{1,2})([a-z]?)_", base)
    if m_num:
        return m_num.group(1).zfill(2) + m_num.group(2), False
    return str(seq_num).zfill(2), False


def _build_quick_grid_html(items, active_doc_id):
    if not items:
        return ""
    buttons = []
    doc_seq = 0
    for item in items:
        base = os.path.basename(item["file"].replace("\\", "/").lower())
        is_nav_special = base in ("index.html", "index.htm", "index.md", "_index.html") or "learn_summary" in base or "frontmatter" in base
        if not is_nav_special:
            doc_seq += 1
        btn_text, is_special = _extract_grid_badge(item, doc_seq)

        cls_list = ["chap-grid-btn"]
        if is_special:
            cls_list.append("special-btn")
        if item["id"] == active_doc_id:
            cls_list.append("active")

        href_name = os.path.basename(item["file"])
        buttons.append(
            f'<a class="{" ".join(cls_list)}" href="{html.escape(href_name, quote=True)}" '
            f'data-internal-doc="{html.escape(item["id"], quote=True)}" '
            f'title="{html.escape(item["title"], quote=True)}">{btn_text}</a>'
        )

    return (
        '<div class="index-quick-grid-card">'
        '<div class="index-quick-grid-title">🔢 Bàn Phím Số Chọn Chương Nhanh</div>'
        f'<div class="chapter-grid">{"".join(buttons)}</div>'
        "</div>"
    )


def compile_markdown_to_html(
    md_text,
    title,
    tag,
    css_rel_path,
    quick_grid_items=None,
    active_doc_id=None,
    valid_doc_stems=None,
    source_sha256=None,
):
    word_count, read_minutes = estimate_read_stats(md_text)
    body_html, has_mermaid = render_markdown_body(md_text, valid_doc_stems=valid_doc_stems)

    if quick_grid_items:
        body_html = _build_quick_grid_html(quick_grid_items, active_doc_id) + "\n" + body_html

    mermaid_cdn = (
        '<script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"></script>\n'
        if has_mermaid
        else ""
    )

    mermaid_runtime = """
let mermaidRenderCounter = 0;
function waitForMermaid(maxWaitMs = 5000, intervalMs = 60)
{
    return new Promise(resolve =>
    {
        if (typeof mermaid !== 'undefined') { resolve(true); return; }
        const start = Date.now();
        const timer = setInterval(() =>
        {
            if (typeof mermaid !== 'undefined') { clearInterval(timer); resolve(true); }
            else if (Date.now() - start >= maxWaitMs) { clearInterval(timer); resolve(false); }
        }, intervalMs);
    });
}
async function renderAllMermaidDiagrams()
{
    const targets = document.querySelectorAll('.mermaid-render-target');
    if (!targets.length) { return; }
    if (typeof mermaid === 'undefined')
    {
        const ok = await waitForMermaid();
        if (!ok) { return; }
    }
    const theme = document.documentElement.getAttribute('data-theme') || 'dark';
    const isDark = theme === 'dark';
    try
    {
        mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'loose',
            theme: isDark ? 'dark' : 'default',
            themeVariables: isDark ? {
                darkMode: true, background: '#18191e', primaryColor: '#202228',
                primaryTextColor: '#f9fafb', primaryBorderColor: '#454955', lineColor: '#38bdf8',
                secondaryColor: '#1f2127', tertiaryColor: '#121316',
                fontFamily: 'JetBrains Mono, Plus Jakarta Sans, monospace', fontSize: '13px'
            } : {
                darkMode: false, background: '#f0ece1', primaryColor: '#e2ddd0',
                primaryTextColor: '#111827', primaryBorderColor: '#b5ac99', lineColor: '#0369a1',
                secondaryColor: '#faf7f0', tertiaryColor: '#f4f0e6',
                fontFamily: 'JetBrains Mono, Plus Jakarta Sans, monospace', fontSize: '13px'
            }
        });
    }
    catch (e) {}
    for (const target of targets)
    {
        const sid = target.getAttribute('data-snippet-id');
        const codeEl = document.getElementById(sid);
        if (!codeEl) { continue; }
        const raw = codeEl.textContent.trim();
        if (!raw) { continue; }
        mermaidRenderCounter++;
        const rid = 'm_' + sid + '_' + mermaidRenderCounter;
        try
        {
            const { svg } = await mermaid.render(rid, raw);
            target.innerHTML = svg;
        }
        catch (err)
        {
            const stray = document.getElementById(rid) || document.getElementById('d' + rid);
            if (stray && stray.parentNode) { stray.parentNode.removeChild(stray); }
            target.innerHTML = '<div class="mermaid-render-error"><div class="mermaid-err-title">⚠️ Không thể dựng sơ đồ tự động</div><div class="mermaid-err-desc">Nhấn "Mã nguồn" để xem cấu trúc gốc.</div></div>';
        }
    }
}
function toggleMermaidSource(snippetId, btn)
{
    const vp = document.getElementById('viewport-' + snippetId);
    const src = document.getElementById('source-' + snippetId);
    if (!vp || !src) { return; }
    const showing = src.style.display !== 'none';
    src.style.display = showing ? 'none' : 'block';
    vp.style.display = showing ? 'flex' : 'none';
    if (btn)
    {
        btn.textContent = showing ? 'Mã nguồn' : 'Xem sơ đồ';
        btn.classList.toggle('active', !showing);
    }
}
window.addEventListener('DOMContentLoaded', renderAllMermaidDiagrams);
""" if has_mermaid else ""

    escaped_title = html.escape(title, quote=True)
    escaped_tag = html.escape(tag, quote=True)
    sha_meta = (
        f'\n    <meta name="source-md-sha256" content="{html.escape(source_sha256, quote=True)}">'
        if source_sha256
        else ""
    )

    full_html = f"""<!DOCTYPE html>
<html lang="vi" data-theme="dark" data-techdocs-compiled="true">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>{escaped_title}</title>
    <meta name="doc-title" content="{escaped_title}">
    <meta name="doc-tag" content="{escaped_tag}">{sha_meta}
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="{html.escape(css_rel_path, quote=True)}">
</head>
<body>
    <main class="doc-page">
        <header class="doc-header-card">
            <div class="doc-tag-row">
                <span class="doc-tag">{escaped_tag}</span>
                <span class="doc-read-time">⏱️ ~{read_minutes} phút đọc ({word_count:,} từ)</span>
            </div>
            <h1 class="doc-main-title">{escaped_title}</h1>
        </header>
        <article class="doc-body">
{body_html}
        </article>
    </main>
    {mermaid_cdn}<script>
    (function()
    {{
        try
        {{
            const savedTheme = localStorage.getItem('techdocs_theme');
            if (savedTheme === 'light' || savedTheme === 'dark')
            {{
                document.documentElement.setAttribute('data-theme', savedTheme);
            }}
            const fontIdx = parseInt(localStorage.getItem('techdocs_font_size'), 10);
            const sizes = ['14px', '16px', '18px', '20px'];
            if (!Number.isNaN(fontIdx) && sizes[fontIdx])
            {{
                document.documentElement.style.fontSize = sizes[fontIdx];
            }}
        }}
        catch (e) {{}}
    }})();

    function copyCode(elemId, btn)
    {{
        const elem = document.getElementById(elemId);
        if (!elem || !navigator.clipboard) {{ return; }}
        navigator.clipboard.writeText(elem.innerText).then(() =>
        {{
            const textSpan = btn.querySelector('.btn-copy-text');
            const iconSpan = btn.querySelector('.btn-copy-icon');
            const origText = textSpan ? textSpan.textContent : btn.textContent;
            if (textSpan) {{ textSpan.textContent = 'Đã chép!'; }}
            if (iconSpan) {{ iconSpan.textContent = '✔️'; }}
            btn.classList.add('copied');
            setTimeout(() =>
            {{
                if (textSpan) {{ textSpan.textContent = origText; }}
                if (iconSpan) {{ iconSpan.textContent = '📋'; }}
                btn.classList.remove('copied');
            }}, 1800);
        }});
    }}

    window.addEventListener('message', function(e)
    {{
        const data = e.data;
        if (!data || typeof data !== 'object') {{ return; }}
        if (data.type === 'techdocs:theme' && (data.theme === 'dark' || data.theme === 'light'))
        {{
            document.documentElement.setAttribute('data-theme', data.theme);
            if (typeof renderAllMermaidDiagrams === 'function')
            {{
                renderAllMermaidDiagrams();
            }}
        }}
        else if (data.type === 'techdocs:fontsize' && data.fontSize)
        {{
            document.documentElement.style.fontSize = data.fontSize;
        }}
    }});
    {mermaid_runtime}
    </script>
</body>
</html>
"""
    return full_html, word_count, read_minutes


def _strip_duplicate_badge_from_title(title_text, badge):
    cleaned = (title_text or "").strip()
    if not cleaned:
        return cleaned
    if badge and badge not in ("Mục Lục", "Tổng Quan", "Lời Tựa"):
        num_no_pad = badge.lstrip("0") or "0"
        patterns = [
            rf"^(?:Chương|Bài|Module|Phần)\s+0*{re.escape(num_no_pad)}[a-z]?\s*[:.\-–—]\s*",
            rf"^0*{re.escape(num_no_pad)}[a-z]?(?:\.\d+)?\s*[:.\-–—]\s*",
            rf"^0*{re.escape(num_no_pad)}[a-z]?\s+(?=[A-ZÀ-Ỵa-zà-ỵ])",
        ]
        for pat in patterns:
            updated = re.sub(pat, "", cleaned, count=1, flags=re.IGNORECASE).strip()
            if updated and updated != cleaned:
                cleaned = updated
                break
    return cleaned


def build_collection_index_html(col_meta, items, css_rel_path):
    """Generate a uniform, clean standalone HTML index page for a collection."""
    col_id = col_meta["id"]
    raw_category = (col_meta.get("category") or col_id).strip()
    icon = (col_meta.get("icon") or "📚").strip()
    desc = (col_meta.get("desc") or "").strip()
    tag = (col_meta.get("tag") or col_id.upper()).strip()
    index_id = f"{col_id}_INDEX"

    clean_category = raw_category
    if icon and clean_category.startswith(icon):
        clean_category = clean_category[len(icon):].strip()
    clean_category_no_num = re.sub(r"^\d+\.\s*", "", clean_category).strip()

    page_title = f"Mục Lục — {clean_category_no_num or clean_category}"
    grid_items = [{"id": index_id, "title": page_title, "file": "_index.html"}] + list(items)
    quick_grid = _build_quick_grid_html(grid_items, index_id)

    cards = []
    doc_seq = 0
    for item in items:
        base = os.path.basename(item["file"].replace("\\", "/").lower())
        is_nav_special = base in ("index.html", "index.htm", "index.md", "_index.html") or "learn_summary" in base or "frontmatter" in base
        if not is_nav_special:
            doc_seq += 1
        badge, _ = _extract_grid_badge(item, doc_seq)
        display_title = _strip_duplicate_badge_from_title(item["title"], badge)
        kw = item.get("keywords", "").strip()
        prefix = f"content/{col_id}/"
        rel_href = item["file"][len(prefix):] if item["file"].startswith(prefix) else os.path.basename(item["file"])
        search_blob = f"{badge} {display_title} {kw}".lower().strip()
        cards.append(
            f'<a class="index-doc-card" href="{html.escape(rel_href, quote=True)}" '
            f'data-internal-doc="{html.escape(item["id"], quote=True)}" '
            f'data-search="{html.escape(search_blob, quote=True)}">'
            f'<span class="index-doc-num">{html.escape(badge)}</span>'
            f'<span class="index-doc-title">{html.escape(display_title)}</span>'
            f'<span class="index-doc-arrow" aria-hidden="true">›</span>'
            f"</a>"
        )

    escaped_title = html.escape(page_title, quote=True)
    escaped_tag = html.escape(tag, quote=True)

    full_html = f"""<!DOCTYPE html>
<html lang="vi" data-theme="dark" data-techdocs-compiled="true">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>{escaped_title}</title>
    <meta name="doc-title" content="{escaped_title}">
    <meta name="doc-tag" content="{escaped_tag}">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="{html.escape(css_rel_path, quote=True)}">
</head>
<body>
    <main class="doc-page">
        <header class="doc-header-card">
            <div class="doc-tag-row">
                <span class="doc-read-time">📚 {len(items)} bài viết</span>
            </div>
            <h1 class="doc-main-title">{html.escape(icon)} {html.escape(clean_category_no_num or clean_category)}</h1>
            <p class="index-header-desc">{html.escape(desc)}</p>
        </header>
        <article class="doc-body">
            {quick_grid}
            <div class="index-filter-wrap">
                <input type="search" id="index-filter-input" class="index-filter-input" placeholder="🔍 Lọc nhanh tài liệu trong mục lục...">
            </div>
            <div class="index-doc-list" id="index-doc-list">
                {"".join(cards)}
            </div>
        </article>
    </main>
    <script>
    (function()
    {{
        try
        {{
            const savedTheme = localStorage.getItem('techdocs_theme');
            if (savedTheme === 'light' || savedTheme === 'dark')
            {{
                document.documentElement.setAttribute('data-theme', savedTheme);
            }}
            const fontIdx = parseInt(localStorage.getItem('techdocs_font_size'), 10);
            const sizes = ['14px', '16px', '18px', '20px'];
            if (!Number.isNaN(fontIdx) && sizes[fontIdx])
            {{
                document.documentElement.style.fontSize = sizes[fontIdx];
            }}
        }}
        catch (e) {{}}

        const filterInput = document.getElementById('index-filter-input');
        if (filterInput)
        {{
            filterInput.addEventListener('input', () =>
            {{
                const q = filterInput.value.toLowerCase().trim();
                document.querySelectorAll('.index-doc-card').forEach(card =>
                {{
                    const hay = card.getAttribute('data-search') || '';
                    card.style.display = (!q || hay.includes(q)) ? 'flex' : 'none';
                }});
            }});
        }}

        window.addEventListener('message', (e) =>
        {{
            const data = e.data;
            if (!data || typeof data !== 'object') {{ return; }}
            if (data.type === 'techdocs:theme' && (data.theme === 'dark' || data.theme === 'light'))
            {{
                document.documentElement.setAttribute('data-theme', data.theme);
            }}
            else if (data.type === 'techdocs:fontsize' && data.fontSize)
            {{
                document.documentElement.style.fontSize = data.fontSize;
            }}
        }});
    }})();
    </script>
</body>
</html>
"""
    word_count, read_minutes = estimate_read_stats(f"{clean_category} {desc} " + " ".join(it["title"] for it in items))
    return full_html, word_count, read_minutes

