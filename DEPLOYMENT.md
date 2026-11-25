# Despliegue y operación

Este documento describe cómo funciona actualmente `shared-notepad` en el servidor Debian y cómo publicar nuevas versiones.

## Arquitectura actual

```text
Internet (https://notas.drefe.space)
   |
   v
Cloudflare Tunnel (túnel administrado + DNS)
   |
   v
cloudflared.service
   |
   v
Node.js / Express (127.0.0.1:3000)
   |
   +-- public/                 Interfaz web
   +-- storage/note.txt        Nota persistente
   +-- storage/uploads/<usuario>/  Archivos y carpetas separados por usuario
   +-- storage/notes_data_by_user.json  Notas separadas por usuario
   +-- storage/kanban_data_by_user.json Tareas Kanban separadas por usuario
```

El servidor está en `192.168.0.62`, con Debian 13, y la aplicación está instalada en:

```text
/var/www/shared-notepad
```

La aplicación Node.js escucha en el puerto `3000`. El acceso público entra por **`https://notas.drefe.space`**: `cloudflared` mantiene una conexión saliente segura hacia Cloudflare y enruta el dominio hacia `http://127.0.0.1:3000`.

## Servicios de systemd

### Aplicación Node.js

```bash
systemctl status shared-notepad
systemctl restart shared-notepad
systemctl stop shared-notepad
systemctl start shared-notepad
journalctl -u shared-notepad -f
```

Comprobación de salud:

```bash
curl http://127.0.0.1:3000/health
```

Respuesta esperada:

```json
{"ok":true}
```

### Cloudflare Tunnel (`notas.drefe.space`)

El dominio `https://notas.drefe.space` está configurado a través de un túnel administrado de Cloudflare (`cloudflared`) que apunta a `http://127.0.0.1:3000`.

```bash
systemctl status cloudflared
systemctl restart cloudflared
journalctl -u cloudflared -f
```

Comprobación pública rápida:

```bash
curl -I https://notas.drefe.space/health
```

*(Nota: si en algún entorno de pruebas se usa `cloudflared-quick`, el servicio correspondiente es `cloudflared-quick.service`).*

## Publicar cambios desde Windows

El acceso SSH debe estar configurado para `root@192.168.0.62`.

Desde PowerShell, situado en la carpeta del proyecto:

```powershell
cd d:\Github\shared-notepad
.\deploy\publish.ps1
```

El script:

1. Copia `package.json`, `package-lock.json`, `server.js` y el `.env` local, reemplazando la configuración del servidor.
2. Copia el contenido de `public/`.
3. Copia los archivos de despliegue.
4. Ejecuta `npm ci --omit=dev` en Debian.
5. Ajusta los permisos del `.env` subido.
6. Ajusta permisos para `www-data`.
7. Reinicia `shared-notepad`.
8. Comprueba `/health`.

Para otro servidor o ruta:

```powershell
.\deploy\publish.ps1 -Server root@OTRA_IP -RemotePath /var/www/otra-app
```

El script no copia `storage/` ni `node_modules/`. El `.env` se copia de forma intencional para permitir actualizar la configuración; sigue excluido de Git mediante `.gitignore` y nunca debe publicarse en GitHub.

## Publicar manualmente desde Debian

Si los cambios ya fueron copiados al servidor:

```bash
cd /var/www/shared-notepad
npm ci --omit=dev
chown -R www-data:www-data /var/www/shared-notepad
chmod 600 .env
systemctl restart shared-notepad
curl --fail http://127.0.0.1:3000/health
```

También existe:

```bash
cd /var/www/shared-notepad
bash deploy/update.sh
```

Ese script está pensado para una instalación que tenga el proyecto conectado a un repositorio Git. Para la instalación actual, la publicación recomendada es `publish.ps1` desde Windows.

## Variables de entorno

El archivo real está en:

```text
/var/www/shared-notepad/.env
```

Contenido esperado:

```env
APP_PASSWORD=una_contraseña_segura
APP_SECRET=un_secreto_largo_y_aleatorio
PORT=3000
```

No subir `.env` a GitHub ni compartirlo. Si se cambia `PORT`, también debe cambiarse la URL de origen de Cloudflare Tunnel.

## Datos persistentes

La aplicación no usa base de datos:

```text
/var/www/shared-notepad/storage/notes_data_by_user.json
/var/www/shared-notepad/storage/uploads/invitado/
/var/www/shared-notepad/storage/uploads/efe/
/var/www/shared-notepad/storage/uploads/casa/
/var/www/shared-notepad/storage/uploads/chamba/
```

Cada perfil tiene sus propios grupos, notas y archivos. Los datos antiguos que estaban mezclados se migran al perfil `Invitado` para conservarlos.

Antes de migrar o reinstalar, hacer una copia:

```bash
tar -czf /root/shared-notepad-backup-$(date +%F).tar.gz \
  /var/www/shared-notepad/storage \
  /var/www/shared-notepad/.env
```

## Diagnóstico rápido

Si aparece `ERR_CONNECTION_REFUSED` o un error 502 de Cloudflare en `https://notas.drefe.space`:

```bash
systemctl is-active shared-notepad
systemctl is-active cloudflared
curl http://127.0.0.1:3000/health
journalctl -u shared-notepad -n 50 --no-pager
journalctl -u cloudflared -n 50 --no-pager
```

Si la aplicación local responde en `127.0.0.1:3000/health` pero `https://notas.drefe.space` no:

```bash
systemctl restart cloudflared
journalctl -u cloudflared -n 30 --no-pager
```

Si `npm start` indica que el puerto está ocupado:

```bash
ss -ltnp | grep ':3000'
systemctl restart shared-notepad
```

No iniciar manualmente otro `node server.js` mientras `shared-notepad` esté activo.

## Otras páginas en el mismo servidor

Cada aplicación adicional debe tener, idealmente:

```text
/var/www/otra-aplicacion
/etc/systemd/system/otra-aplicacion.service
```

Cada una debe usar un puerto local diferente. Por ejemplo:

```text
shared-notepad: 3000
otra-aplicacion: 3001
```

En el túnel administrado de Cloudflare se pueden configurar múltiples hostnames en el mismo servidor, por ejemplo:

```text
notas.drefe.space  -> http://127.0.0.1:3000
otra.drefe.space   -> http://127.0.0.1:3001
```

Así se pueden alojar varias páginas sin exponer directamente sus puertos y sin que una aplicación interfiera con otra.
