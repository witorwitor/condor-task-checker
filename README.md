# Condor task checker

Browser-based checker for Condor 3 soaring tasks. It compares a flight plan with your template, checks airspace, terrain, weather and the start, and helps you fix problems before you fly.

**Created with the help of Claude AI.** The idea, the rules and the testing in Condor come from a Condor pilot. The code was written by Claude, an AI made by Anthropic.

This is work in progress and has not been released yet. Keep a copy of your task files. It is a helper for a flight simulator: never use it for real flying.

## Use it

Download `Task checker v0.5.html` and open it in Chrome or Edge. Choose your Condor folder, your flight plans and your templates on the Folders page, then open a task. Your files stay on your computer, and the Condor folder is only read.

To let Chrome remember access to the folders, keep `Start task checker.bat` next to the page and start it from there. It needs Python and opens the page from an address on your own computer. The OpenStreetMap background works only when the page is opened from a web address.

The page is in English and Polish: the switch is at the top right. The CWC2027 template is built in as an example, so you can see what a template looks like before you make your own.

The About page in the checker explains every check.

## Development

`python build.py` joins `src` into one page, `Task checker v<version>.html`, in this folder. It needs Python 3 only. The version is at the top of `src/app.js`.

| File | What |
|---|---|
| `src/lang.js`, `src/lang/pl.json` | Languages: English texts stand in the code, translations in one file per language |
| `src/geo.js` | Condor map metres to latitude and longitude, and back. `TC.zoneEdge` (outer edge of a weather zone) is written to follow CLK |
| `src/fpl.js` | Reads and changes the task file, and works out the sectors |
| `src/air.js` | Reads the landscape's airspace file. `TC.isAllowed` says which airspace gliders may fly in (template: `Check.AllowedClasses`) |
| `src/terrain.js` | Reads the landscape's terrain file, only the part around the task |
| `src/weather.js` | Weather zones and cloud base |
| `src/template.js` | Templates, and the name, unit and group of every setting |
| `templates/CWC2027_V1.0.txt` | The example template that `build.py` puts into the page |
| `src/checks.js` | All checks, the rain check with moving zones included |
| `src/tow.js` | The tow plane's way compared with terrain, and converting a task to an airstart |
| `src/files.js` | Folders, permissions, saving |
| `src/map.js`, `src/section.js` | Map and cross section |
| `src/app.js`, `src/page.html`, `src/style.css` | Controls and looks |
| `src/leaflet.js`, `src/leaflet.css` | Leaflet 1.9.4, the map library |
| `tests/core.js` | Checks readers and rules (Node.js) |
| `tests/page.js` | Uses the page in Chrome with stand-in folders (Node.js and Playwright) |
| `tests/lang.js` | Lists texts that a language file still lacks, and finds wrong placeholders (Node.js) |

`tests/core.js` and `tests/page.js` are written for particular Condor tasks, a template and Condor's AA3 landscape files. These are not included, so those two do not run from this repository alone. `tests/lang.js` does.

### Adding a language

1. Copy `src/lang/pl.json` to a file named after the language code, such as `de.json`.
2. Change `name` (shown in the switch), `locale`, `decimal` (decimal sign) and `forms` (the plural forms of the language, as in `Intl.PluralRules`, for example `["one", "other"]`).
3. Translate the right-hand side of `texts`. The left-hand side is the English text and must stay as it is. `{0}`, `{1}` are values and may change places. `{0:błąd|błędy|błędów}` picks the word for the number, in the order of `forms`.
4. Translate the right-hand side of `settings`, the short explanations below Condor's settings.
5. Run `python build.py`. The language appears in the switch. A text without a translation is shown in English; `node tests/lang.js` lists them.

Condor's own terms and values (Airstart, cloud base, weather zone, maximum start altitude) stay in English in every language, as in the task file. The note that "Approve task" writes into a task is always in English.

## Licence

GNU General Public License v3.0, see [LICENSE](LICENSE). Leaflet is included under its own BSD 2-Clause licence, see [licenses/Leaflet-LICENSE.txt](licenses/Leaflet-LICENSE.txt).
