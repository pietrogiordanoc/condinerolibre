# CDL · Piloto de cupones
Propuesta: Velas Japonesas, 25 canjes, 72 horas para reclamar y acceso individual al curso sin tarjeta ni cambios de suscripción. No activa Radar ni modifica planes existentes.

- Administración: `/admin/marketing/cupones/`. Crear un código, elegir curso/plazas/horas, copiar el enlace por canal; revisar canjes y pausar.
- Alumno: `/cdl-portal/dashboard/cupon/?coupon=...&source=...`. Login o registro existente; email verificado; canje atómico; acceso desde Mi Academia.
- El límite es global por código, incluso si una cuenta se elimina. El origen declarado en la URL es orientativo. No concede consentimiento de marketing ni envía email.
- La migración no crea campañas. El super admin debe aprobar la oferta y ejecutar la migración revisada en Supabase antes de probar en una cuenta de prueba. Verificar los resultados con el esquema real y después publicar el frontend; activar la campaña únicamente con autorización. No anunciar hasta verificar end-to-end.
- Pruebas aisladas: PostgreSQL mediante PGlite 0.6.4, datos sintéticos. Copiar el SQL y el archivo de pruebas a una carpeta temporal; allí ejecutar `npm install --no-save @electric-sql/pglite@0.6.4` y `node test-coupons.mjs`. 14 grupos de pruebas aprobados. No equivale a una prueba en Supabase de producción.
