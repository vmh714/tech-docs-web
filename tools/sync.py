import argparse
import datetime
from html.parser import HTMLParser
import json
import os
import re
import shutil
import subprocess
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_ROOT = os.path.dirname(SCRIPT_DIR)
CONFIG_PATH = os.path.join(SCRIPT_DIR, "sources.json")

CONTENT_ROOT = os.path.join(WEB_ROOT, "content")
MANIFEST_JS_PATH = os.path.join(WEB_ROOT, "js", "manifest.js")
MANIFEST_JSON_PATH = os.path.join(CONTENT_ROOT, "manifest.json")
LEGACY_DATA_JS_PATH = os.path.join(WEB_ROOT, "js", "docs_data.js")

DOC_EXTENSIONS = {".md", ".html", ".htm"}
ASSET_EXTENSIONS = {".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif"}
SKIP_DIRS = {".git", ".obsidian", ".vscode", "node_modules", "__pycache__", "_archive"}


class HtmlMetaParser(HTMLParser):
    """Lightweight HTML metadata extractor using standard library HTMLParser."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta_tags = {}
        self.title_text = []
        self.h1_text = []
        self._in_title = False
        self._in_h1 = False
        self._h1_done = False

    def handle_starttag(self, tag, attrs):
        tag_lower = tag.lower()
        attr_map = {k.lower(): v for k, v in attrs if k}
        if tag_lower == "meta":
            name = (attr_map.get("name") or attr_map.get("property") or "").strip().lower()
            content = (attr_map.get("content") or "").strip()
            if name and content:
                self.meta_tags[name] = content
        elif tag_lower == "title":
            self._in_title = True
        elif tag_lower == "h1" and not self._h1_done:
            self._in_h1 = True

    def handle_endtag(self, tag):
        tag_lower = tag.lower()
        if tag_lower == "title":
            self._in_title = False
        elif tag_lower == "h1" and self._in_h1:
            self._in_h1 = False
            self._h1_done = True

    def handle_data(self, data):
        if self._in_title:
            self.title_text.append(data)
        if self._in_h1:
            self.h1_text.append(data)


def load_config():
    if not os.path.exists(CONFIG_PATH):
        raise FileNotFoundError(f"Missing config file: {CONFIG_PATH}")
    with open(CONFIG_PATH, "r", encoding="utf-8") as fp:
        return json.load(fp)


def save_config(cfg):
    with open(CONFIG_PATH, "w", encoding="utf-8") as fp:
        json.dump(cfg, fp, ensure_ascii=False, indent=2)
        fp.write("\n")


def resolve_vault_path(vault_root, rel_or_abs):
    if os.path.isabs(rel_or_abs):
        return os.path.normpath(rel_or_abs)
    return os.path.normpath(os.path.join(vault_root, rel_or_abs))


def slugify_id(text):
    slug = text.strip().lower()
    slug = re.sub(r"[^a-z0-9_\-]+", "_", slug)
    slug = re.sub(r"_+", "_", slug).strip("_")
    return slug or "collection"


def prettify_folder_name(folder_name):
    cleaned = re.sub(r"^\d+[_\-\s]+", "", folder_name)
    cleaned = cleaned.replace("_", " ").replace("-", " ").strip()
    return cleaned.title() if cleaned else folder_name


def extract_md_title(content, filename, book_code=""):
    if filename.lower() == "index.md":
        return f"Mục Lục & Lộ Trình Sách ({book_code} Index)"
    if "frontmatter" in filename.lower():
        return f"Lời Nói Đầu & Giới Thiệu ({book_code} Frontmatter)"

    lines = [line.strip() for line in content.splitlines() if line.strip()]
    if not lines:
        base = os.path.splitext(filename)[0]
        return base.replace("_", " ").title()

    if len(lines) >= 2 and lines[0].lower().startswith("## chương"):
        ch_prefix = lines[0].replace("#", "").strip()
        sub_title = lines[1].replace("#", "").replace("*", "").strip()
        return f"{ch_prefix}: {sub_title}"

    for line in lines[:8]:
        if line.startswith("#"):
            cleaned = re.sub(r"^#+\s*", "", line)
            cleaned = cleaned.replace("*", "").strip()
            cleaned = re.sub(r"^(Chương\s+\d+)\.", r"\1:", cleaned, flags=re.IGNORECASE)
            if cleaned:
                return cleaned

    base = os.path.splitext(filename)[0]
    return base.replace("_", " ").title()


def extract_html_metadata(content, filename, default_tag):
    parser = HtmlMetaParser()
    try:
        parser.feed(content)
        parser.close()
    except Exception:
        pass

    meta_title = parser.meta_tags.get("doc-title", "").strip()
    tag_title = "".join(parser.title_text).strip()
    h1_title = "".join(parser.h1_text).strip()

    if meta_title:
        title = meta_title
    elif tag_title:
        title = tag_title
    elif h1_title:
        title = h1_title
    else:
        base = os.path.splitext(filename)[0]
        title = base.replace("_", " ").replace("-", " ").title()

    tag = parser.meta_tags.get("doc-tag", "").strip() or default_tag
    kw_parts = []
    if parser.meta_tags.get("keywords"):
        kw_parts.append(parser.meta_tags["keywords"])
    if parser.meta_tags.get("description"):
        kw_parts.append(parser.meta_tags["description"])
    keywords = " ".join(kw_parts).strip()

    return title, tag, keywords


def build_sort_key(mode):
    def chapter_key(rel_path):
        fn = os.path.basename(rel_path).lower()
        if fn in ("index.md", "index.html", "index.htm"):
            return (0, -1, fn)
        m = re.search(r"ch(\d+)", fn)
        if m:
            return (1, int(m.group(1)), fn)
        m_num = re.match(r"^(\d+)", fn)
        if m_num:
            return (1, int(m_num.group(1)), fn)
        return (2, 9999, rel_path.lower())

    def numeric_key(rel_path):
        fn = os.path.basename(rel_path).lower()
        if fn in ("index.md", "index.html", "index.htm"):
            return (0, -1, fn)
        m = re.match(r"^(\d+)", fn)
        if m:
            return (1, int(m.group(1)), fn)
        return (2, 9999, rel_path.lower())

    def alpha_key(rel_path):
        return (0, 0, rel_path.lower())

    if mode == "chapter":
        return chapter_key
    if mode == "numeric":
        return numeric_key
    return alpha_key


def collect_files_safe(src_dir, recursive=False, skip_files=None):
    """Walk directory safely, dereferencing symlinks/junctions while preventing cycles."""
    if skip_files is None:
        skip_files = set()
    else:
        skip_files = set(skip_files)

    doc_files = []
    asset_files = []

    if not os.path.exists(src_dir):
        return doc_files, asset_files

    if not recursive:
        for entry in os.listdir(src_dir):
            full_path = os.path.join(src_dir, entry)
            if not os.path.isfile(full_path):
                continue
            if entry in skip_files:
                continue
            ext = os.path.splitext(entry)[1].lower()
            if ext in DOC_EXTENSIONS:
                doc_files.append(entry)
            elif ext in ASSET_EXTENSIONS:
                asset_files.append(entry)
        return doc_files, asset_files

    visited_realpaths = set()
    for dirpath, dirnames, filenames in os.walk(src_dir, followlinks=True):
        real_dir = os.path.realpath(dirpath)
        if real_dir in visited_realpaths:
            dirnames[:] = []
            continue
        visited_realpaths.add(real_dir)

        dirnames[:] = [
            d for d in dirnames
            if d.lower() not in SKIP_DIRS and not d.startswith(".")
        ]

        rel_dir = os.path.relpath(dirpath, src_dir)
        for fn in filenames:
            if fn in skip_files or fn.startswith("."):
                continue
            rel_file = fn if rel_dir == "." else os.path.join(rel_dir, fn)
            ext = os.path.splitext(fn)[1].lower()
            if ext in DOC_EXTENSIONS:
                doc_files.append(rel_file)
            elif ext in ASSET_EXTENSIONS:
                asset_files.append(rel_file)

    return doc_files, asset_files


def clean_dir_contents(target_dir):
    if os.path.exists(target_dir):
        shutil.rmtree(target_dir)
    os.makedirs(target_dir, exist_ok=True)


def make_doc_id(collection_id, rel_path):
    norm_rel = rel_path.replace("\\", "/")
    no_ext = os.path.splitext(norm_rel)[0]
    if "/" not in no_ext:
        return f"{collection_id}_{no_ext}"
    safe_sub = re.sub(r"[^a-zA-Z0-9_\-]+", "_", no_ext)
    return f"{collection_id}_{safe_sub}"


def process_collection(vault_root, col_cfg):
    col_id = col_cfg["id"]
    src_dir = resolve_vault_path(vault_root, col_cfg["source_dir"])
    dst_dir = os.path.join(CONTENT_ROOT, col_id)
    default_tag = col_cfg.get("tag", col_id.upper())
    sort_mode = col_cfg.get("sort", "alpha")
    recursive = bool(col_cfg.get("recursive", False))
    skip_files = set(col_cfg.get("skip_files", []))

    if not os.path.exists(src_dir):
        print(f"Warning: Directory not found {src_dir}")
        return None

    clean_dir_contents(dst_dir)
    items = []
    seen_ids = set()

    # Handle extra prepended/appended files (e.g., cpp_summary)
    extra_prepend = []
    extra_append = []
    for extra in col_cfg.get("extra_files", []):
        extra_src = resolve_vault_path(vault_root, extra["path"])
        if not os.path.exists(extra_src):
            print(f"Warning: Extra file not found {extra_src}")
            continue
        fn = os.path.basename(extra_src)
        dst_file = os.path.join(dst_dir, fn)
        shutil.copy2(extra_src, dst_file)
        with open(extra_src, "r", encoding="utf-8", errors="replace") as fp:
            text = fp.read()

        ext = os.path.splitext(fn)[1].lower()
        doc_format = "html" if ext in (".html", ".htm") else "md"
        tag = extra.get("tag", default_tag)
        if doc_format == "html":
            title, tag, keywords = extract_html_metadata(text, fn, tag)
        else:
            title = extract_md_title(text, fn, tag)
            keywords = ""

        doc_id = extra.get("id") or make_doc_id(col_id, fn)
        seen_ids.add(doc_id)
        rel_web_path = os.path.relpath(dst_file, WEB_ROOT).replace("\\", "/")
        entry = {
            "id": doc_id,
            "title": title,
            "file": rel_web_path,
            "tag": tag,
            "format": doc_format,
            "keywords": keywords,
        }
        if extra.get("prepend", False):
            extra_prepend.append(entry)
        else:
            extra_append.append(entry)

    doc_files, asset_files = collect_files_safe(src_dir, recursive=recursive, skip_files=skip_files)

    # Copy supporting assets (images, standalone SVG files)
    for rel_asset in asset_files:
        src_asset = os.path.join(src_dir, rel_asset)
        dst_asset = os.path.join(dst_dir, rel_asset)
        os.makedirs(os.path.dirname(dst_asset), exist_ok=True)
        shutil.copy2(src_asset, dst_asset)

    sorted_docs = sorted(doc_files, key=build_sort_key(sort_mode))
    main_items = []
    for rel_doc in sorted_docs:
        src_doc = os.path.join(src_dir, rel_doc)
        dst_doc = os.path.join(dst_dir, rel_doc)
        os.makedirs(os.path.dirname(dst_doc), exist_ok=True)
        shutil.copy2(src_doc, dst_doc)

        with open(src_doc, "r", encoding="utf-8", errors="replace") as fp:
            text = fp.read()

        fn = os.path.basename(rel_doc)
        ext = os.path.splitext(fn)[1].lower()
        doc_format = "html" if ext in (".html", ".htm") else "md"

        if doc_format == "html":
            title, tag, keywords = extract_html_metadata(text, fn, default_tag)
        else:
            title = extract_md_title(text, fn, default_tag)
            tag = default_tag
            keywords = ""

        doc_id = make_doc_id(col_id, rel_doc)
        if doc_id in seen_ids:
            doc_id = f"{doc_id}_{len(seen_ids)}"
        seen_ids.add(doc_id)

        rel_web_path = os.path.relpath(dst_doc, WEB_ROOT).replace("\\", "/")
        main_items.append({
            "id": doc_id,
            "title": title,
            "file": rel_web_path,
            "tag": tag,
            "format": doc_format,
            "keywords": keywords,
        })

    items = extra_prepend + main_items + extra_append
    if not items:
        return None

    return {
        "id": col_id,
        "category": col_cfg["category"],
        "icon": col_cfg.get("icon", "📘"),
        "desc": col_cfg.get("desc", ""),
        "items": items,
    }


def discover_knowledge_collections(vault_root, auto_cfg, existing_ids):
    """Auto-discover root HTML/MD files and subdirectories (including NTFS Junctions) under 00_Knowledge_Web."""
    discovered = []
    if not auto_cfg or not auto_cfg.get("enabled", False):
        return discovered

    root_rel = auto_cfg.get("root", "00_Knowledge_Web")
    root_dir = resolve_vault_path(vault_root, root_rel)
    if not os.path.exists(root_dir):
        os.makedirs(root_dir, exist_ok=True)
        return discovered

    # 1. Root-level files go into default_collection (e.g. knowledge_notes)
    def_col = dict(auto_cfg.get("default_collection", {}))
    def_id = def_col.get("id", "knowledge_notes")
    def_col["id"] = def_id
    def_col["source_dir"] = root_rel
    def_col["recursive"] = False
    def_col.setdefault("category", "🧠 Tri Thức Kỹ Thuật (HTML/SVG)")
    def_col.setdefault("icon", "🧠")
    def_col.setdefault("tag", "HTML/SVG")
    def_col.setdefault("desc", "Kho tri thức chuyên sâu HTML + Inline SVG từ Obsidian Vault")
    def_col.setdefault("sort", "numeric")

    root_cat = process_collection(vault_root, def_col)
    if root_cat:
        discovered.append(root_cat)
        existing_ids.add(def_id)

    # 2. Each subfolder or NTFS Junction becomes its own collection
    entries = sorted(os.listdir(root_dir), key=lambda s: s.lower())
    for entry in entries:
        if entry.startswith(".") or entry.lower() in SKIP_DIRS:
            continue
        sub_path = os.path.join(root_dir, entry)
        if not os.path.isdir(sub_path):
            continue

        col_id = slugify_id(entry)
        if col_id in existing_ids:
            col_id = f"kw_{col_id}"

        meta = {}
        meta_path = os.path.join(sub_path, "_meta.json")
        if os.path.exists(meta_path):
            try:
                with open(meta_path, "r", encoding="utf-8") as fp:
                    meta = json.load(fp)
            except Exception as exc:
                print(f"Warning: Failed reading {meta_path}: {exc}")

        pretty = prettify_folder_name(entry)
        sub_cfg = {
            "id": col_id,
            "category": meta.get("title") or meta.get("category") or pretty,
            "icon": meta.get("icon", "📂"),
            "tag": meta.get("tag") or pretty.upper()[:14],
            "desc": meta.get("desc", f"Tri thức đồng bộ từ nhánh {entry}"),
            "source_dir": os.path.join(root_rel, entry),
            "sort": meta.get("sort", "numeric"),
            "recursive": True,
            "skip_files": meta.get("skip_files", ["_meta.json"]),
        }
        cat = process_collection(vault_root, sub_cfg)
        if cat:
            discovered.append(cat)
            existing_ids.add(col_id)

    return discovered


def prune_stale_content_dirs(active_ids):
    if not os.path.exists(CONTENT_ROOT):
        return
    for name in os.listdir(CONTENT_ROOT):
        full = os.path.join(CONTENT_ROOT, name)
        if os.path.isdir(full) and name not in active_ids:
            shutil.rmtree(full)
            print(f"Pruned stale content directory: content/{name}")


def sync_all():
    cfg = load_config()
    vault_root = cfg["vault_root"]
    os.makedirs(CONTENT_ROOT, exist_ok=True)
    os.makedirs(os.path.dirname(MANIFEST_JS_PATH), exist_ok=True)

    manifest = []
    existing_ids = set()

    for col_cfg in cfg.get("collections", []):
        cat = process_collection(vault_root, col_cfg)
        if cat:
            manifest.append(cat)
            existing_ids.add(cat["id"])
            print(f"Ingested {cat['id']}: {len(cat['items'])} documents")

    auto_cats = discover_knowledge_collections(vault_root, cfg.get("auto_discover"), existing_ids)
    for cat in auto_cats:
        manifest.append(cat)
        print(f"Auto-discovered {cat['id']}: {len(cat['items'])} documents")

    prune_stale_content_dirs({c["id"] for c in manifest})

    build_version = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    with open(MANIFEST_JS_PATH, "w", encoding="utf-8") as fp:
        fp.write("// AUTO-GENERATED BY tools/sync.py - DO NOT EDIT DIRECTLY\n")
        fp.write(f'window.DOCS_BUILD_VERSION = "{build_version}";\n')
        fp.write("const DOCS_MANIFEST = ")
        json.dump(manifest, fp, ensure_ascii=False, indent=2)
        fp.write(";\n")

    with open(MANIFEST_JSON_PATH, "w", encoding="utf-8") as fp:
        json.dump({
            "build_version": build_version,
            "collections": manifest,
        }, fp, ensure_ascii=False, indent=2)
        fp.write("\n")

    if os.path.exists(LEGACY_DATA_JS_PATH):
        os.remove(LEGACY_DATA_JS_PATH)
        print(f"Removed legacy bundle: {LEGACY_DATA_JS_PATH}")

    total_docs = sum(len(c["items"]) for c in manifest)
    manifest_kb = os.path.getsize(MANIFEST_JS_PATH) / 1024.0
    print("=" * 60)
    print(f"COMPLETE! Ingested {total_docs} documents across {len(manifest)} collections:")
    for cat in manifest:
        print(f"  - {cat['category']} [{cat['id']}]: {len(cat['items'])} docs")
    print(f"Manifest saved to: {MANIFEST_JS_PATH} ({manifest_kb:.1f} KB)")
    print("=" * 60)


def create_ntfs_junction(link_path, target_dir):
    if os.path.exists(link_path):
        print(f"Link path already exists: {link_path}")
        return
    os.makedirs(os.path.dirname(link_path), exist_ok=True)
    result = subprocess.run(
        ["cmd", "/c", "mklink", "/J", link_path, target_dir],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if result.returncode != 0:
        raise RuntimeError(f"mklink /J failed: {result.stderr or result.stdout}")
    print(result.stdout.strip())


def handle_link_command(args):
    cfg = load_config()
    vault_root = cfg["vault_root"]
    target_dir = os.path.normpath(os.path.abspath(args.link))
    if not os.path.isdir(target_dir):
        raise FileNotFoundError(f"Target directory does not exist: {target_dir}")

    slug = slugify_id(args.name or os.path.basename(target_dir))
    if args.vault_dest:
        link_path = resolve_vault_path(vault_root, args.vault_dest)
    else:
        auto_root = cfg.get("auto_discover", {}).get("root", "00_Knowledge_Web")
        link_path = resolve_vault_path(vault_root, os.path.join(auto_root, slug))

    create_ntfs_junction(link_path, target_dir)

    if args.vault_dest:
        register_collection(
            cfg,
            source_rel=args.vault_dest,
            col_id=slug,
            title=args.title or prettify_folder_name(slug),
            icon=args.icon or "📂",
            tag=args.tag or slug.upper()[:14],
            desc=args.desc or f"Linked external source ({target_dir})",
            sort_mode=args.sort or "numeric",
            recursive=True,
        )
    else:
        if any([args.title, args.icon, args.tag, args.desc, args.sort]):
            meta = {
                "title": args.title or prettify_folder_name(slug),
                "icon": args.icon or "📂",
                "tag": args.tag or slug.upper()[:14],
                "desc": args.desc or f"Tri thức từ {target_dir}",
                "sort": args.sort or "numeric",
            }
            meta_file = os.path.join(link_path, "_meta.json")
            with open(meta_file, "w", encoding="utf-8") as fp:
                json.dump(meta, fp, ensure_ascii=False, indent=2)
                fp.write("\n")
            print(f"Saved collection metadata: {meta_file}")


def register_collection(cfg, source_rel, col_id, title, icon, tag, desc, sort_mode, recursive=True):
    collections = cfg.setdefault("collections", [])
    existing = next((c for c in collections if c["id"] == col_id), None)
    entry = {
        "id": col_id,
        "category": title,
        "icon": icon,
        "tag": tag,
        "desc": desc,
        "source_dir": source_rel.replace("\\", "/"),
        "sort": sort_mode,
        "recursive": recursive,
        "skip_files": [],
    }
    if existing:
        existing.update(entry)
    else:
        collections.append(entry)
    save_config(cfg)
    print(f"Registered collection '{col_id}' -> {source_rel}")


def handle_register_command(args):
    cfg = load_config()
    vault_root = cfg["vault_root"]
    src_abs = resolve_vault_path(vault_root, args.register)
    if not os.path.isdir(src_abs):
        raise FileNotFoundError(f"Vault directory not found: {src_abs}")

    col_id = slugify_id(args.id or os.path.basename(src_abs))
    register_collection(
        cfg,
        source_rel=args.register,
        col_id=col_id,
        title=args.title or prettify_folder_name(col_id),
        icon=args.icon or "📂",
        tag=args.tag or col_id.upper()[:14],
        desc=args.desc or f"Tri thức từ {args.register}",
        sort_mode=args.sort or "numeric",
        recursive=True,
    )


def deploy_to_git(commit_message):
    status = subprocess.run(
        ["git", "-C", WEB_ROOT, "status", "--porcelain"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=True,
    )
    if not status.stdout.strip():
        print("No changes detected in tech_docs_web. Skipping commit/push.")
        return

    subprocess.run(["git", "-C", WEB_ROOT, "add", "-A"], check=True)
    msg = commit_message or f"docs: sync knowledge base ({datetime.datetime.now().strftime('%Y-%m-%d %H:%M')})"
    subprocess.run(["git", "-C", WEB_ROOT, "commit", "-m", msg], check=True)
    subprocess.run(["git", "-C", WEB_ROOT, "push", "origin", "main"], check=True)
    print("Deployed successfully to origin/main (Vercel auto-build triggered).")


def parse_args():
    parser = argparse.ArgumentParser(
        description="Sync Obsidian Vault (HTML/SVG + Markdown + NTFS Junctions) into TechDocs Web."
    )
    parser.add_argument("--link", help="External folder path to link via Windows NTFS Junction.")
    parser.add_argument("--name", help="Folder/collection slug name when using --link.")
    parser.add_argument("--vault-dest", help="Optional custom Vault relative path for --link.")
    parser.add_argument("--register", help="Vault-relative directory path to register in sources.json.")
    parser.add_argument("--id", help="Collection ID when using --register.")
    parser.add_argument("--title", help="Display title for linked/registered collection.")
    parser.add_argument("--icon", help="Emoji icon for collection card.")
    parser.add_argument("--tag", help="Short badge tag for documents in collection.")
    parser.add_argument("--desc", help="Short description for collection card.")
    parser.add_argument("--sort", choices=["numeric", "chapter", "alpha"], help="Document sort order.")
    parser.add_argument("--deploy", action="store_true", help="Commit and push synced web files to origin/main.")
    parser.add_argument("--message", "-m", help="Custom git commit message when using --deploy.")
    return parser.parse_args()


def main():
    args = parse_args()
    if args.link:
        handle_link_command(args)
    elif args.register:
        handle_register_command(args)

    sync_all()

    if args.deploy:
        deploy_to_git(args.message)


if __name__ == "__main__":
    main()
