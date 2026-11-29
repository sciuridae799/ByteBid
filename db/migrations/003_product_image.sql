-- Add real uploaded image URL support to products
ALTER TABLE products ADD COLUMN image_url VARCHAR(512) NOT NULL DEFAULT '' AFTER badge;
