# CDL · Piloto de cupones
Propuesta: Velas Japonesas, 25 canjes, 72 horas para reclamar y acceso individual al curso sin tarjeta ni cambios de suscripción. No activa Radar ni modifica planes existentes.

- Administración: `/admin/marketing/cupones/`. Crear un código, elegir curso/plazas/horas, copiar el enlace por canal; revisar canjes y pausar.
- Alumno: `/cdl-portal/dashboard/cupon/?coupon=...&source=...`. Portada visual del curso, precio publicado tachado, GRATIS con cupón válido; el código del enlace se consulta automáticamente. Registro o login integrado con captcha, teléfono, consentimiento voluntario y email verificado; canje atómico; acceso desde Mi Academia. La fuente y curso sugeridos por la URL nunca son autorización. No hay nueva migración por el rediseño visual.
- El límite es global por código, incluso si una cuenta se elimina. El origen declarado en la URL es orientativo. No concede consentimiento de marketing ni envía email.
- La migración no crea campañas. El super admin debe aprobar la oferta y ejecutar la migración revisada en Supabase antes de probar en una cuenta de prueba. Verificar los resultados con el esquema real y después publicar el frontend; activar la campaña únicamente con autorización. No anunciar hasta verificar end-to-end.
- Pruebas aisladas: PostgreSQL mediante PGlite 0.6.4, datos sintéticos. Copiar el SQL y el archivo de pruebas a una carpeta temporal; allí ejecutar `npm install --no-save @electric-sql/pglite@0.6.4` y `node test-coupons.mjs`. 14 grupos de pruebas aprobados. No equivale a una prueba en Supabase de producción.

- UI: pruebas de navegador local con Supabase y CAPTCHA simulados, sin registros ni peticiones reales. Usar Playwright y @sparticuz/chromium únicamente como dependencias de desarrollo temporales; ejecutar `node admin/marketing/tests/test-landing.cjs` desde el checkout. Casos: oferta preaplicada, login y canje, metadatos de curso verificados, código inválido, registro con confirmación y diseño móvil.
