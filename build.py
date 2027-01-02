"""Joins the files in src into one page.  Usage: python build.py [output folder]   (default: this folder)"""
import datetime, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
EXAMPLE = "CWC2027_V1.0"      # the template in templates that everybody sees
SCRIPTS = ["lang", "geo", "weather", "fpl", "air", "terrain", "template", "checks", "over", "tow", "files", "map", "section", "sky", "app"]   # order matters


def read(name, folder="src"):
    with open(os.path.join(HERE, folder, name), encoding="utf-8") as fh:
        return fh.read()


code = "\n".join([read("leaflet.js").replace("//# sourceMappingURL=leaflet.js.map", ""), "var TC = globalThis.TC = {};", "TC.BUILT = '%s';" % datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "TC.LANGS = %s;" % json.dumps({f[:-5]: json.loads(read(f, os.path.join("src", "lang"))) for f in sorted(os.listdir(os.path.join(HERE, "src", "lang"))) if f.endswith(".json")}, ensure_ascii=False), "TC.EXAMPLE = %s;" % json.dumps({"name": EXAMPLE, "text": read(EXAMPLE + ".txt", "templates")})] + [read(s + ".js") for s in SCRIPTS])
version = re.search(r"TC\.VERSION = '([^']+)'", code)[1]
page = read("page.html").replace("/*LEAFLETSTYLE*/", re.sub(r"url\([^)]*\)", "none", read("leaflet.css"))).replace("/*STYLE*/", read("style.css")).replace("/*SCRIPT*/", code.replace("</script", "<\\/script"))
out = sys.argv[1] if len(sys.argv) > 1 else HERE
os.makedirs(out, exist_ok=True)
path = os.path.join(out, f"Task checker v{version}.html")
with open(path, "w", encoding="utf-8", newline="\n") as fh:
    fh.write(page)
print(path)
