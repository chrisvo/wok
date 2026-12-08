# Wok

Wok is a desktop app for making and opening ZIP files. Drop in a folder, pick a compression setting, and save a ZIP. Open an existing archive to search its paths and see how much space each file takes before extracting it.

![Wok creating a ZIP from a folder with nested files](docs/wok.png)

## Install Wok

Choose the installer for your platform from [GitHub Releases](https://github.com/chrisvo/wok/releases/latest). Wok bundles Bun and opens in its own window.

| Platform | Install |
| --- | --- |
| macOS, Apple Silicon or Intel | Open the matching `.dmg` and drag Wok into Applications. The app is ad hoc signed and has no Apple notarization. |
| Windows x64 | Run the `-setup.exe` installer, then launch Wok from Start. The installer has no publisher signature. |
| Debian or Ubuntu x64 | Open the `.deb` in your software installer, or install it with `sudo apt install ./Wok-<version>-linux-amd64.deb`. Launch Wok from your app menu. |

## Windows Explorer shortcuts

The Windows installer adds two commands to File Explorer. On Windows 11, right-click and choose **Show more options** to see them.

- **Create ZIP with Wok** saves a Deflate ZIP beside the selected file or folder. A folder named `Photos` becomes `Photos.zip`. A file named `notes.txt` becomes `notes.txt.zip`.
- **Extract Here with Wok** unpacks the selected ZIP into a new folder beside the archive.

The shortcuts work on one selection at a time and run in the background. If a name is taken, Wok uses the next numbered name, such as `Photos (2).zip`. Folder compression includes empty folders and skips symbolic links. Uninstalling Wok removes both commands.

## Run from source

Building Wok requires [Bun](https://bun.com/docs/installation) with [native ZIP support](https://github.com/oven-sh/bun/pull/49771) and Node.js 22.12 or later. If your Bun build predates ZIP support, switch to canary with `bun upgrade --canary`.

```sh
git clone https://github.com/chrisvo/wok.git
cd wok
bun install --frozen-lockfile
bun run desktop
```

To run the browser version, use `bun run start` and open [127.0.0.1:4173](http://127.0.0.1:4173).

## Work with archives

**Create ZIP.** Drop files or folders into Wok, or choose them with the file pickers. Files inside a folder keep their relative paths. Choose a name and click **Create and save** on desktop or **Create and download** in the browser. Deflate is the default for compatibility with standard ZIP readers. Store skips compression, and Zstandard is an option if your reader supports it.

**Open ZIP.** Choose or drop one archive to see its paths, original sizes, and packed sizes. Use **Filter by path** to find an entry without extracting the archive.

**Extract to disk.** Wok writes to a new folder in your Downloads folder under `Wok` each time. Use **File → Open Extractions Folder** in the desktop app to find it, or copy the folder path from the result. Set `WOK_OUTPUT_DIR` to choose a different destination when running Wok from a terminal. The browser version also accepts `WOK_PORT`.

```sh
WOK_OUTPUT_DIR="$HOME/Archives" WOK_PORT=4400 bun run start
```

The browser version accepts up to 128 MiB per operation. The desktop app reads files directly from disk and has no upload limit. Folder selections include the files exposed by the file picker, so empty folders are omitted when creating a ZIP.

## How it works

Wok uses [`Bun.Archive`](https://bun.com/docs/runtime/archive#zip-archives) to compress and extract files on multiple threads. Its archive browser reads the ZIP index through Bun’s `node:zlib` implementation without inflating the entries. In the desktop app, Electron passes user-selected file paths to the bundled Bun engine. Bun reads the inputs and writes the ZIP directly on disk. All ZIP operations run on your computer.

## Benchmarks

These are median **create / extract** times in milliseconds for standard ZIP with Deflate level 6. Wok is Desktop v0.3.0, 7-Zip is 26.06, Info-ZIP uses Zip 3.0 and UnZip 6.00, and Python is 3.12.3.

| Input | Wok Desktop | 7-Zip | Info-ZIP | Python `zipfile` |
| --- | ---: | ---: | ---: | ---: |
| 800 small files, 25 MiB | 14.7 / 11.6 | 136.2 / 61.5 | 207.3 / 94.3 | 215.8 / 75.4 |
| One text file, 64 MiB | 17.5 / 38.4 | 4,666.6 / 106.9 | 565.3 / 200.5 | 508.7 / 119.1 |
| Mixed text and binary, 80 MiB | 35.5 / 15.5 | 248.0 / 58.8 | 1,126.8 / 258.5 | 1,000.1 / 93.4 |

On the mixed bundle, Wok created a 66.17 MiB ZIP about 7× as fast as 7-Zip and extracted it about 3.8× as fast. The 7-Zip archive was 66.43 MiB.

### Desktop changes and direct Bun

The same 80 MiB bundle shows what changed when Wok Desktop switched to passing file paths to Bun. The two desktop versions produced the same-sized ZIP. [Wok v0.3.0 release](https://github.com/chrisvo/wok/releases/tag/v0.3.0)

| Tool | Create ms | List ms | Extract ms |
| --- | ---: | ---: | ---: |
| Wok Desktop v0.2.0 | 277.0 | 83.4 | 102.1 |
| Wok Desktop v0.3.0 | 35.5 | 5.2 | 15.5 |
| Bun CLI, including process startup | 50.2 | 18.6 | 26.1 |
| Bun, already running | 31.5 | 0.5 | 10.1 |

The earlier browser run took 268.5 ms to create and 97.3 ms to extract that bundle. In the v0.2.0 compression-mode tests, Store produced an 80.01 MiB ZIP versus 66.17 MiB for Deflate, with less than 1 ms difference in creation time. Zstandard produced an 11% smaller ZIP on the many-small-files fixture, at 3.35 MiB versus 3.78 MiB for Deflate.

### Test setup

Tests used generated inputs on the same Linux x64 machine with an Intel Core i9-13900K. Each case had seven timed runs after a warm-up, with a warm filesystem cache. Tools extracted their own archives and the extracted files were verified byte for byte. Desktop timers excluded time spent in file pickers and save dialogs. Tool comparisons combine separate runs on the same fixtures. Each implementation defines its own compression levels. The timings cover ZIP on Linux. Windows desktop workflows and WinRAR performance are unmeasured.

### Where the tools fit

Wok focuses on creating, inspecting, and extracting ZIPs. 7-Zip covers more formats, supports encrypted ZIPs, and ships a smaller Windows installer. The measured Wok v0.3.0 Windows installer was about 185 MB versus 1.6 MB for 7-Zip 26.06. WinRAR creates RAR archives and can split them into volumes. [7-Zip features](https://www.7-zip.org/) · [WinRAR features](https://www.win-rar.com/features.html?L=0)

## Development

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run desktop:package
```

The packaging command writes an installer for the current platform to `dist/`. A Git tag matching the package version triggers the [release workflow](.github/workflows/desktop-release.yml), which builds, tests, and publishes the installers and their SHA-256 checksums.

Wok is released under the [MIT license](LICENSE).
