# Security headers for every response from the production image (included by nginx.conf).
#
# Content-Security-Policy: scripts only from this site; fonts and their CSS from Google Fonts;
# inline style="" attributes allowed (the page uses them), inline <style>/<script> blocks not.
# img-src allows data: URLs for the freeway planner's mini-map.
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
