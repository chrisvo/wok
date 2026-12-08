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

## Development

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run desktop:package
```

The packaging command writes an installer for the current platform to `dist/`. A Git tag matching the package version triggers the [release workflow](.github/workflows/desktop-release.yml), which builds, tests, and publishes the installers and their SHA-256 checksums.

Wok is released under the [MIT license](LICENSE).
