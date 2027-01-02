# Condor task checker

Checks a Condor 3 soaring task before you fly it. Open a flight plan (.fpl) in your browser, compare it with a template, see it on a map with airspace, terrain and weather, and fix what is wrong with a click.

![The checker with an example task: map with airspace and weather zones, a cross section along the task, and the list of checks](docs/task-check.jpg)

*An example task with made-up airspace. Map: © OpenStreetMap contributors, SRTM, © OpenTopoMap (CC-BY-SA). Terrain in the cross section: Terrain Tiles on AWS.*

**Created with the help of Claude AI.** The idea, the rules and the testing in Condor come from a Condor pilot. The code was written by Claude, an AI made by Anthropic. The method for drawing the weather zone borders was first worked out with ChatGPT.

> This is a beta version. Keep a copy of your task files, and look at a changed task in Condor before you use it. It is a helper for a flight simulator: never use it for real flying.

## What it checks

- **Settings:** every setting in your template against the task, such as sector sizes, penalties, rope length and what is allowed. The task date can be an exact date or a season, and the start time can lie between two times.
- **Airspace and penalty zones:** whether there is enough room below them, or above them up to the clouds, in every sector and along every leg. A leg through a tight area is a warning. It is an error when there is no way around.
- **Start and finish:** whether the maximum start altitude and the minimum finish altitude are high enough above the ground, and not too high for the cloud base, or for the inversion with blue thermals.
- **Release:** whether it is in or near airspace, too close to the clouds or too low. For an airstart also whether it is behind the start line, at a good distance and high enough above the start altitude.
- **Aerotow:** whether terrain blocks the tow plane's way to the start, and whether the release there is clear of clouds and airspace. The tow plane's climb is an estimate.
- **Rain:** whether a weather zone with overdevelopment reaches a turnpoint while the task is flown. Moving zones are followed.
- **Edge of the landscape:** whether a turnpoint is too close to the edge, where gliders cannot fly.

Airspace that is disabled in the task is left out. The checker reads the airspace and terrain of the landscape you have installed.

## What you see

- **Map:** the task, the airspace and the weather zones with their cloud base, direction and speed. The outer border of a zone is an approximation of the one Condor draws. Yellow marks places with too little room below and above airspace, red marks airspace down to the ground on a leg that cannot be flown over. Point at the map to list the airspace there.
- **Cross section:** terrain and airspace along the whole task, with the room that is needed.
- **Weather:** all weather settings of each weather zone, with a picture of its clouds, in place of the cross section. This is only for looking, nothing is changed there.
- **List of checks:** what is wrong, why, and what you can do about it. A warning you accept can be acknowledged with the eye button.

![The weather of a zone below the map, with a picture of its clouds and all its settings](docs/weather.png)

## What it can fix

- Set wrong settings to the template's values, one by one or all together.
- Raise or lower the release, or drag it to another place on the map (airstart).
- Add a weather zone with higher clouds at the release, or remove a weather zone.
- Disable airspace on a leg, in a sector or near the release, one by one.
- Convert an aerotow to an airstart.
- Change the maximum start altitude, the minimum finish altitude, and the bottom and top of a penalty zone.

Nothing is written to your task file until you press **Approve task** or save the changes, and every change can be undone before that. Approve task also adds a note to the task's description in Condor, with the template and the date.

## Templates

A template holds the settings your tasks should have. The CWC2027 template is built in as an example. You can change it, make your own from a task you have open, and keep them all in one folder.

![The Templates page with the CWC2027 example](docs/templates.png)

## How to use it

1. Download the zip file of the newest version from the [Releases page](https://github.com/witorwitor/condor-task-checker/releases), unpack it, and open `Task checker v0.5.html` in Chrome or Edge on a computer.
2. On the **Folders** page, choose your Condor folder, your flight plans and your templates.
3. Open a task, choose a template and go through the list.

The page is in English and Polish: the switch is at the top right. Your files stay on your computer. Only the map pictures come from the internet.

> [!IMPORTANT]
> **The task file in your flight plans folder is overwritten when you press Approve task, or save it without approval. No old copy is kept.**

Templates are written to your templates folder when you save them. The folder where Condor is installed, with its landscapes, is only read.

To let Chrome remember access to the folders, keep `Start task checker.bat` next to the page and start it from there. It needs Python and opens the page from an address on your own computer. The street map works only when the page is opened from a web address, such as this one.

The About page in the checker explains every check in detail. If something looks wrong, please open an [issue](https://github.com/witorwitor/condor-task-checker/issues) and say what you expected.

## Development

`python build.py` joins `src` into one page, `Task checker v<version>.html`, in this folder. It needs Python 3 only. The version is at the top of `src/app.js`.

| File | What |
|---|---|
| `src/lang.js`, `src/lang/pl.json` | Languages: English texts stand in the code, translations in one file per language |
| `src/geo.js` | Condor map metres to latitude and longitude, and back. `TC.zoneEdge` (outer edge of a weather zone) approximates how Condor draws it |
| `src/fpl.js` | Reads and changes the task file, and works out the sectors |
| `src/air.js` | Reads the landscape's airspace file. `TC.isAllowed` says which airspace gliders may fly in (template: `Check.AllowedClasses`) |
| `src/terrain.js` | Reads the landscape's terrain file, only the part around the task |
| `src/weather.js` | Weather zones and cloud base |
| `src/template.js` | Templates, and the name, unit and group of every setting |
| `templates/CWC2027_V1.0.txt` | The example template that `build.py` puts into the page |
| `src/checks.js` | All checks, the rain check with moving zones included |
| `src/over.js` | Flying over airspace: the open heights above it, up to the clouds, and which areas are connected |
| `src/tow.js` | The tow plane's way compared with terrain, and converting a task to an airstart |
| `src/files.js` | Folders, permissions, saving |
| `src/sky.js` | The weather of a zone below the map: the picture and all values. `TC.WEATHER_WORDS` holds Condor's words for the numbers in the task file, as far as they are known |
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

Condor's own terms and values (Airstart, weather zone, maximum start altitude) stay in English in every language, as in the task file. Cloud base is translated (Polish: podstawa chmur). The note that "Approve task" writes into a task is always in English.

## Licence

GNU General Public License v3.0, see [LICENSE](LICENSE). Leaflet is included under its own BSD 2-Clause licence, see [licenses/Leaflet-LICENSE.txt](licenses/Leaflet-LICENSE.txt).
