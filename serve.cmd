@echo off
REM Double-click this to edit the album with Save writing straight into this repo.
REM Runs a local web server rooted at this folder and opens the editor.
REM (Opening editor.html by double-click uses file:// which CANNOT write into the
REM  folder — Save would only download. localhost fixes that.)
cd /d "%~dp0"
set PORT=8000
echo Serving %CD% at http://localhost:%PORT%/
echo Opening editor... (close this window to stop the server)
start "" "http://localhost:%PORT%/editor.html"
python -m http.server %PORT% 2>nul || py -m http.server %PORT%
