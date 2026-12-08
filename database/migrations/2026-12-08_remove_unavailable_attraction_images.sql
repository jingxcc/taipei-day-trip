-- Remove unavailable images for 228 Peace Park and Taipei Water Park.
-- Safe to rerun: only deletes images and preserves the two remaining Water Park URLs.
START TRANSACTION;

DELETE FROM image_url
WHERE attraction_id IN (
    SELECT id
    FROM attraction
    WHERE attraction_name = '二二八和平公園'
);

DELETE FROM image_url
WHERE attraction_id IN (
    SELECT id
    FROM attraction
    WHERE attraction_name = '臺北自來水園區'
)
AND url NOT IN (
    'https://www.travel.taipei/image/180718',
    'https://www.travel.taipei/image/63612'
);

COMMIT;
