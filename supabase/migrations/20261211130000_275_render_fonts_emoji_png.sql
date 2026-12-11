-- The slide bake keeps Noto emoji pictures beside the render fonts (render-fonts/emoji/*.png, since 2026-12-10),
-- but the bucket took only font files, so every picture was refused and the emoji was dropped from the slide
-- (Fabrizio's flag, 2026-12-11). The bucket takes PNG too.
update storage.buckets
   set allowed_mime_types = array['font/ttf', 'application/octet-stream', 'image/png']
 where id = 'render-fonts';
