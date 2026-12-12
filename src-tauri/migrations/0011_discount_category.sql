UPDATE categories SET name = 'Discount (' || id || ')' WHERE built_in = 0 AND name = 'Discount';
INSERT INTO categories (name, description, kind, sort_order, built_in)
SELECT 'Discount', 'Coupons and discounts taken off a purchase', 'spending', COALESCE(MAX(sort_order), 0) + 1, 1 FROM categories;
