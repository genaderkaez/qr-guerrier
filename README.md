# Guerrier · Alias de pago por evento

Aplicación web para reducir demoras y errores al reunir alias de pago de trabajadores convocados para un evento.

## Flujo de uso

1. El encargado abre `https://qr-guerrier.vercel.app/` e ingresa su clave privada.
2. Verifica presencialmente el DNI de cada trabajador y lo escanea, o carga nombre y DNI manualmente.
3. La aplicación agrega a la persona a la nómina y muestra un QR privado con su enlace personal de un solo uso, válido durante 12 horas. También permite copiar el enlace.
4. El trabajador abre ese enlace y escribe nombre, DNI y alias. Solo se asocia el alias si los datos coinciden con la nómina del evento.
5. Si los datos no coinciden, el envío queda en revisión. El encargado puede comprobar la identidad presencialmente y guardar el alias correcto.
6. El encargado descarga un CSV compatible con Excel cuando todos terminaron de cargar. Al cerrar el evento, puede borrar la nómina y sus revisiones.

## Acceso y datos

- La clave del encargado vive en `GUERRIER_ADMIN_KEY`, como variable sensible de producción en Vercel; no se guarda en el repositorio.
- Nómina, documentos, alias y casos en revisión se guardan en un Vercel Blob privado asociado al proyecto. Las funciones del servidor son las únicas que leen o escriben esos datos.
- Los endpoints de administración exigen la clave. Cada envío de trabajador exige un token aleatorio de un solo uso; el enlace general no habilita cargas.
- El enlace personal es una autorización temporal: entregarlo únicamente a la persona verificada, en el momento.
- Descargar el CSV crea una copia local. Guardarla y eliminarla de acuerdo con el proceso de la empresa.
- “Finalizar evento” borra la nómina y las revisiones del evento activo. Descargar antes cualquier dato que la empresa necesite conservar.

## DNI y alias

La cámara intenta leer PDF417 o QR cuando el navegador y el dispositivo admiten esos formatos. Confirmar siempre nombre y DNI mirando el documento. Si falla, usar ingreso manual. Antes de depender del escaneo, probar los DNI que usa el equipo.

La aplicación nunca pide claves bancarias, códigos de seguridad ni números completos de tarjeta. La lectura del alias organiza el dato para el proceso de pago; no realiza transferencias.

## Publicación

El repositorio está vinculado a Vercel. Cada cambio en `main` crea una nueva publicación; la carpeta estática publicada es `dist` y las funciones de servidor están en `api/`. El QR se genera en la propia aplicación, sin enviar el enlace a un servicio externo.

