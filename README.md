# Media Link Extractor

A Chrome Manifest V3 extension that scans the active browser tab and extracts direct links to media and downloadable files.

## What It Finds

- Audio: MP3, WAV, OGG, M4A, FLAC, and related formats
- Video: MP4, WEBM, MOV, MKV, AVI, and related formats
- Images: JPG, PNG, GIF, SVG, WEBP, AVIF, and responsive `srcset` images
- Documents and text: TXT, PDF, CSV, JSON, XML, DOCX, XLSX, PPTX, ZIP, subtitles, and similar files
- Embedded files from anchors, media tags, `source`, `object`, `embed`, and common social preview metadata

## Usage

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click Load unpacked and select this project folder.
4. Open any normal webpage.
5. Click the extension icon, then click Scan Page.

Chrome blocks extensions from scanning protected pages like `chrome://`, the Chrome Web Store, and some browser-owned pages.

## Permissions

- `activeTab`: lets the extension scan the currently selected tab after the user clicks the popup.
- `scripting`: required for Manifest V3 script injection into the active tab.
- `downloads`: allows the Download button to save discovered files.
