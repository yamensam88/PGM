@echo off
cd /d "%~dp0"
echo SAUVEGARDE DES DONNEES - lecture seule, rien n'est modifie
echo.
node sauvegarde-donnees.cjs > sortie-sauvegarde.txt 2>&1
type sortie-sauvegarde.txt
pause
