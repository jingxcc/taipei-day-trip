-- Remove all image URLs for Yangmingshan National Park's Lengshuikeng.
START TRANSACTION;

DELETE FROM image_url
WHERE attraction_id IN (
    SELECT id
    FROM attraction
    WHERE attraction_name = '陽明山國家公園_冷水坑'
);

COMMIT;
