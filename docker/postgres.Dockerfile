# init.sh copié dans l'image : Coolify ne monte pas les fichiers du dépôt (un bind mount relatif devient un dossier vide).
FROM postgres:17-alpine
COPY docker/postgres/init.sh /docker-entrypoint-initdb.d/init.sh
