@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo    DEPLOIEMENT PGM
echo ============================================
echo.

REM 1. Lever un eventuel verrou git laisse par un autre outil
if exist ".git\index.lock" del ".git\index.lock"

REM 2. Se placer sur la branche de production
git checkout main
if errorlevel 1 goto erreur

REM 3. Ajouter toutes les modifications preparees
git add -A
if errorlevel 1 goto erreur

REM 4. Enregistrer ce qui n'a pas deja ete committe a la main.
REM    Le message porte la date, pour ne pas reetiqueter du travail deja decrit
REM    ailleurs : les vrais messages sont ecrits au moment du commit, pas ici.
REM    Si tout est deja committe, git commit echoue sans consequence et on pousse.
for /f "tokens=1-3 delims=/ " %%a in ("%date%") do set LEJOUR=%%a-%%b-%%c
git commit -m "chore: fichiers de travail (deploiement du %LEJOUR%)"

REM 5. Envoyer vers GitHub -> Vercel deploie automatiquement
git push
if errorlevel 1 goto erreur

echo.
echo ============================================
echo    OK ! Deploiement envoye.
echo    Va voir l'onglet Deployments sur Vercel.
echo ============================================
echo.
pause
exit /b 0

:erreur
echo.
echo ============================================
echo    Une commande a echoue. Copie le message
echo    ci-dessus et envoie-le a l'assistant.
echo ============================================
echo.
pause
exit /b 1
