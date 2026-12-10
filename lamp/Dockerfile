FROM php:8.4-apache
RUN docker-php-ext-install pdo_mysql
RUN mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY --chmod=644 src/*.php /var/www/src/
COPY --chmod=644 public/* /var/www/html/

RUN chmod 755 /var/www/src
