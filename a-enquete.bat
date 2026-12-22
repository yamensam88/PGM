@echo off
cd /d "%~dp0"
echo ENQUETE - lecture seule, rien ne sera modifie
node enquete-finitions.cjs > sortie-enquete.txt 2>&1
type sortie-enquete.txt
pause
