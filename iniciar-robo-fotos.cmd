@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title Robo de Fotos (AUTOMATRUTH)
cd /d "%~dp0"

rem ===========================================================================
rem  Robo de Fotos - gera as imagens 1 (fundo branco) e 4 (ambientada) no SEU
rem  PC pelo Codex, SEM custo. Os cards 2/3 saem sozinhos no servidor.
rem  Duplo-clique neste arquivo. Na 1a vez ele pede o token e guarda em
rem  .robot-token; depois e so abrir. Pre-requisitos: Node.js + Codex logado.
rem ===========================================================================

set "BASEURL=https://automatruth-automatruth.wflubn.easypanel.host"
set "TOKENFILE=%~dp0.robot-token"
set "ROBOT_TOKEN="

if exist "%TOKENFILE%" set /p ROBOT_TOKEN=<"%TOKENFILE%"
if "!ROBOT_TOKEN!"=="" (
  echo Pegue o token do robo aqui ^(logado, com o projeto aberto^):
  echo   %BASEURL%/api/images/robot-token
  echo.
  set /p ROBOT_TOKEN=Cole o token e tecle Enter:
  > "%TOKENFILE%" echo !ROBOT_TOKEN!
)

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado. Instale em https://nodejs.org e abra de novo.
  echo.
  pause
  exit /b 1
)

echo.
echo Gerando as fotos 1 e 4 no seu PC ^(Codex, sem custo^). Pode minimizar.
echo Para parar: feche esta janela.
echo.
node scripts\codex-image-robot.mjs --base-url %BASEURL% --token !ROBOT_TOKEN! --roles photographic --watch

echo.
echo (O robo parou. Se deu erro de token, apague o arquivo .robot-token e rode de novo.)
pause
