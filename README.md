# Wok

Wok is a local browser app for making and opening ZIP files. Drop in a folder, pick a compression setting, and download a ZIP. Open an existing archive to search its paths and see how much space each file takes before extracting it.

![Wok creating a ZIP from a folder with nested files](docs/wok.png)

## Run Wok

Wok requires [Bun](https://bun.com/docs/installation) with [native ZIP support](https://github.com/oven-sh/bun/pull/49771). If your Bun build predates ZIP support, switch to canary with `bun upgrade --canary`. Wok was tested on Bun `1.4.6-canary.1+87cb532dc`.

```sh
git clone https://github.com/chrisvo/wok.git
cd wok
bun run start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173) in your browser. The app has no runtime packages to install. Press Ctrl+C in the terminal to stop it.

## Work with archives

**Create ZIP.** Drop files or folders into Wok, or choose them with the file pickers. Files inside a folder keep their relative paths. Choose a name and click **Create and download**. Deflate is the default for compatibility with standard ZIP readers. Store skips compression, and Zstandard is an option if your reader supports it.

**Open ZIP.** Choose or drop one archive to see its paths, original sizes, and packed sizes. Use **Filter by path** to find an entry without extracting the archive.

**Extract to disk.** Wok writes to a new subfolder of `~/Downloads/Wok` each time. The result includes the folder path so you can copy it into your file manager. Set `WOK_OUTPUT_DIR` to choose a different destination or `WOK_PORT` to change the local port.

```sh
WOK_OUTPUT_DIR="$HOME/Archives" WOK_PORT=4400 bun run start
```

The browser can send up to 128 MiB per operation. Folder selections include the files the browser exposes, so empty folders are omitted when creating a ZIP.

## How it works

Wok uses [`Bun.Archive`](https://bun.com/docs/runtime/archive#zip-archives) to compress and extract files on multiple threads. Its archive browser reads the ZIP index through Bun’s `node:zlib` implementation without inflating the entries. The server listens on the loopback interface and all ZIP operations run on your computer.

## Development

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
```

Wok is released under the [MIT license](LICENSE).
