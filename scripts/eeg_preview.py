"""Package the two reviewed EEG views into self-contained, offline HTML with embedded typefaces."""
import argparse
import base64
from pathlib import Path
import re

WEB = Path(__file__).resolve().parents[1]/"web"
VIEWS = {
    "graz-b": ("EEG calibration across days", "renderCalibration", "gb-source"),
    "cross-task": ("Movement and imagery", "renderCrossTask", "ct-pca")
}


def source(name):
    return (WEB/name).read_text(encoding="utf-8")


def helpers():
    ui = source("app/js/ui.mjs")
    return "\n".join(ui[ui.index(start):ui.index(end)] for start, end in [
        ("export const $ =", "export const $$"), ("const ICONS", "export function toast"),
        ("export function download", "export function modal"), ("export function pageHead", "export const empty"),
        ("export function table", "export function applyTheme")])


def module(match):
    names, path = match.groups()
    if path == "../ui.mjs":
        return ""
    if not re.fullmatch(r"\.\./\.\./\.\./lib/[a-z-]+\.mjs", path):
        raise ValueError("Unexpected dependency")
    body = source(path.split('../../../')[1])
    # Each published library has a private scope. Resolve only static named imports.
    if re.search(r"^import ", body, re.M):
        raise ValueError("Nested dependencies require explicit review")
    fields = [name.strip().split(" as ") for name in names.split(",")]
    exports = ",".join(pair[-1]+":"+pair[0] for pair in fields)
    bindings = ",".join(pair[-1] for pair in fields)
    return "const {"+bindings+"}=(()=>{\n"+body+"\nreturn {"+exports+"};})();"


def build(view):
    title, render, anchor = VIEWS[view]
    def font(m):
        data = base64.b64encode((WEB/"assets/fonts"/m[1]).read_bytes()).decode()
        return "url(data:font/woff2;base64,"+data+")"
    css = re.sub(r'url\("\.\./fonts/([^"]+)"\)', font, source("assets/css/tokens.css"))+source("app/app.css")
    licenses = "\n".join(p.read_text() for p in sorted((WEB/"assets/fonts").glob("LICENSE*")))
    js = re.sub(r"^import \{([^}]+)\} from '([^']+)';", module, source("app/js/views/"+view+".mjs"), flags=re.M)
    js = re.sub(r"^export (?=const |function )", "", helpers()+"\n"+js, flags=re.M)
    js = js.replace('<a class="btn" href="#research-labs">Laboratories</a>',
                    '<a class="btn" href="#'+anchor+'">'+("PCA study" if view=="cross-task" else "Study notes")+'</a>')
    if view == "cross-task":
        js = js.replace('<a class="btn" href="#ct-pca">PCA study</a>',
                        '<a class="btn" href="#ct-position">Run study</a><a class="btn" href="#ct-pca">PCA study</a>')
    if re.search(r"^(?:export|import) ", js, re.M) or "</script" in js.lower() or not licenses:
        raise ValueError("Unresolved module or font license")
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">
<title>Cerebro OS · {title}</title><style>{css}
main{{max-width:1050px}}#ct-share,#ct-rate{{width:100%;accent-color:var(--accent)}}
.report-brand{{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:14px;margin-bottom:24px;border-bottom:1px solid var(--line-strong);font-weight:600}}
</style></head><body><main><div class="report-brand"><span>Cerebro OS</span>
<span class="small muted">Human EEG · Offline study</span></div><div id="study"></div></main>
<script>'use strict';
{js}
{render}(document.querySelector('#study'));
</script></body></html>
<!-- Font licenses
{licenses.replace('--','—')}
-->"""


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("view", choices=VIEWS)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    html = build(args.view)
    with args.output.open("x", encoding="utf-8") as out:
        out.write(html)
