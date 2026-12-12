ROMANTICISM — GITHUB PAGES PUBLIC ARCHIVE

THIS IS THE PUBLIC WEBSITE PACKAGE. Upload the five files in this ZIP to the root of your GitHub Pages repository, replacing index.html, index-1.html and documents.html.

FILES:
- index.html / index-1.html: portal navigation now opens the read-only archive on GitHub Pages.
- documents.html: public, read-only archive viewer with Researcher (white) and SCP (black) views.
- public-documents-researcher.json / public-documents-scp.json: static public snapshots. They are empty placeholders until you export your real records from the local editor.

DO NOT upload documents-editor.html or wiki-server.js. They are private/local authoring tools and are not included in this public ZIP. Replace the existing documents.html editor in GitHub with this read-only documents.html. Remove wiki-server.js from the GitHub repository if it is currently there.

TO PUBLISH ACTUAL RECORDS:
1. Keep your local editor and local Node server on your Mac.
2. Run: node wiki-server.js
3. Open: http://127.0.0.1:4179/documents-editor.html?view=researcher
   Use ?view=scp for SCP records.
4. In each document, keep PUBLISH IN PUBLIC GITHUB ARCHIVE checked only if you intend to make the entire document public.
5. Click EXPORT PUBLIC COPY.
6. Upload the downloaded public-documents-researcher.json or public-documents-scp.json to your GitHub repository root and commit.

SECURITY / PRIVACY:
GitHub Pages and these JSON snapshots are public. Hidden, password-protected, and unchecked records are excluded from public snapshots. A password on a document is not a safe way to hide content in a static website. Do not publish real confidential, identifying, or sensitive material.
