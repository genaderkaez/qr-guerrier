# Guerrier · Nómina de pagos por evento

Aplicación web para que el encargado registre en un solo paso los datos de pago de cada trabajador convocado para un evento.

## Uso

1. El encargado ingresa con su clave privada.
2. Carga nombre y apellido, DNI y alias que le entrega el trabajador.
3. Guarda el formulario y la persona aparece directamente en la nómina.
4. Puede copiar cada alias, descargar un CSV compatible con Excel, eliminar un registro equivocado o finalizar el evento y borrar la nómina.

## Datos y acceso

- La clave del encargado vive en GUERRIER_ADMIN_KEY como variable sensible en Vercel.
- Nombre, DNI y alias se guardan en un Vercel Blob privado. Solo las funciones autorizadas del servidor acceden a esos datos.
- El DNI debe tener 7 u 8 números. El alias acepta letras, números, puntos, guiones y guiones bajos.
- El sistema evita cargar dos veces el mismo DNI en el evento.
- La descarga genera una copia CSV local. Guardarla y eliminarla de acuerdo con el proceso de la empresa.
- El botón Eliminar quita a la persona de esta nómina y requiere confirmación. Finalizar evento borra la nómina completa.

La aplicación no solicita claves bancarias ni realiza transferencias. El alias se copia para que el encargado lo use en el proceso habitual de pago.

## Publicación

El repositorio está vinculado a Vercel. Los cambios en main se publican automáticamente. La página estática está en dist y las funciones del servidor en api.