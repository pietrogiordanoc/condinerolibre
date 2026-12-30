# CDL Merit — primer piloto MetaTrader 5 (Windows)
**No producción. Solo cuenta DEMO. No es una evaluación certificada.**

1. Abre MetaTrader 5 de escritorio en Windows e inicia sesión en una cuenta **demo**, no real. Puedes usar contraseña de inversor para lectura; si deseas operar manualmente, utiliza tu sesión demo habitual. No compartas la contraseña con CDL ni por chat.
2. Instala Python 3.12 de 64 bits desde [python.org](https://www.python.org/downloads/windows/) si no lo tienes.
3. Extrae los archivos en una carpeta y ejecuta `iniciar-piloto.bat`. La primera ejecución instala el paquete oficial MetaTrader5 en un entorno Python aislado; requiere internet. No instala MT5.
4. Se abre un panel privado en el navegador de tu computadora. Mantén MT5 y la ventana del piloto abiertos. Compara balance, equity, posiciones y transacciones con MT5. Realiza, si deseas, una operación **solo demo** desde MT5 manualmente y verifica los cambios. Cierra el terminal para comprobar el aviso de desconexión.
5. Cierra el piloto con Ctrl+C. La base SQLite queda local en `%USERPROFILE%\.cdl-merit-pilot\audit.sqlite3`. No se transmite a CDL; no envíes credenciales ni datos de cuenta completa. Si tienes varios terminales, ejecuta `.venv\Scripts\python.exe pilot.py --terminal "C:\ruta\terminal64.exe"`.

El conector usa la biblioteca oficial de MetaQuotes (Python/IPC local), nunca llama métodos de trading ni pide contraseñas. Rechaza cuentas reales y a concurso antes de consultar posiciones/historial. El panel escucha exclusivamente en 127.0.0.1; no se aloja en Netlify, no usa CDN, no comparte datos. Lectura cada ~3 s e historial cada ~15 s; los tiempos son aproximados. Reporta brechas >12 s entre capturas y conserva las muestras locales por cuenta. La historia pedida desde 2000 puede estar limitada por el bróker; no demuestra que sea exhaustiva. Las posiciones y snapshots no son atómicos; el drawdown observado no prueba el mínimo exacto intradía. No asigna premios ni calcula cumplimiento final.

Pruebas: `python -m unittest -v test_pilot.py` (sin instalar MT5; terminal simulado). Debe probarse con terminal real Windows y cuenta demo para validar integración, reconciliación y frecuencia. Luego se diseñará el conector central seguro y autorizado (prohibido publicar credenciales o datos en preview).
