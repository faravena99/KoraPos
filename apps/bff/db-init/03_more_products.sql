-- Extra 12 supermarket/bazar products (20 total) with photography, QR/EAN-13 codes, and stock
INSERT INTO categories (id, code, name)
VALUES ('88888888-8888-4888-8888-888888888806', 'FRU', 'Frutas y Frescos')
ON CONFLICT (code) DO NOTHING;

INSERT INTO products (id, sku, name, description, category_id, brand_id, unit_id, tax_rate_id, base_price, cost_price, min_stock, image_url)
VALUES
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb09', 'BEB-003', 'Jugo Naranja Natural 1L', 'Jugo exprimido 100% fruta', '88888888-8888-4888-8888-888888888801', '99999999-9999-4999-8999-999999999902', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 2290.00, 1300.00, 10, 'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb10', 'BEB-004', 'Café Molido Espresso 250g', 'Tueste medio arábica', '88888888-8888-4888-8888-888888888801', '99999999-9999-4999-8999-999999999901', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 4990.00, 3100.00, 8, 'https://images.unsplash.com/photo-1559056199-641a0ac8b55e?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11', 'LAC-002', 'Yogurt Griego Natural 150g', 'Alto en proteína, sin azúcar', '88888888-8888-4888-8888-888888888803', '99999999-9999-4999-8999-999999999903', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 890.00, 520.00, 20, 'https://images.unsplash.com/photo-1488477181946-6428a0291777?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12', 'LAC-003', 'Queso Mantecoso Laminado 250g', 'Láminas frescas selladas', '88888888-8888-4888-8888-888888888803', '99999999-9999-4999-8999-999999999903', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 3490.00, 2200.00, 10, 'https://images.unsplash.com/photo-1486297678162-eb2a19b0a32d?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb13', 'LAC-004', 'Huevos de Campo Bandeja 12u', 'Huevos blancos tamaño grande', '88888888-8888-4888-8888-888888888803', '99999999-9999-4999-8999-999999999901', '55555555-5555-4555-8555-555555555504', '66666666-6666-4666-8666-666666666601', 3690.00, 2400.00, 12, 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb14', 'ABA-004', 'Aceite de Oliva Extra Virgen 500ml', 'Prensado en frío', '88888888-8888-4888-8888-888888888802', '99999999-9999-4999-8999-999999999904', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 6990.00, 4600.00, 6, 'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb15', 'ABA-005', 'Salsa de Tomate Italiana 200g', 'Con albahaca fresca', '88888888-8888-4888-8888-888888888802', '99999999-9999-4999-8999-999999999904', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 990.00, 540.00, 18, 'https://images.unsplash.com/photo-1572449043416-55f4685c9bb7?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb16', 'SNK-002', 'Chocolate Bitter 70% Cacao 100g', 'Barra artesanal', '88888888-8888-4888-8888-888888888804', '99999999-9999-4999-8999-999999999901', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 2590.00, 1450.00, 12, 'https://images.unsplash.com/photo-1511381939415-e44015466834?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb17', 'SNK-003', 'Galletas Chips de Chocolate 180g', 'Crujientes horneadas', '88888888-8888-4888-8888-888888888804', '99999999-9999-4999-8999-999999999904', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 1590.00, 880.00, 15, 'https://images.unsplash.com/photo-1499636136210-6f4ee915583e?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb18', 'LIM-002', 'Papel Higiénico Doble Hoja 12u', 'Pack familiar suave', '88888888-8888-4888-8888-888888888805', '99999999-9999-4999-8999-999999999901', '55555555-5555-4555-8555-555555555504', '66666666-6666-4666-8666-666666666601', 5490.00, 3500.00, 8, 'https://images.unsplash.com/photo-1584556812952-905ffd0c611a?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb19', 'FRU-001', 'Palta Hass Seleccionada (Kg)', 'Maduración lista para consumo', '88888888-8888-4888-8888-888888888806', '99999999-9999-4999-8999-999999999901', '55555555-5555-4555-8555-555555555502', '66666666-6666-4666-8666-666666666601', 4890.00, 3200.00, 6, 'https://images.unsplash.com/photo-1523049673857-eb18f1d7b578?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb20', 'FRU-002', 'Manzana Roja Fuji (Kg)', 'Cosecha fresca de temporada', '88888888-8888-4888-8888-888888888806', '99999999-9999-4999-8999-999999999901', '55555555-5555-4555-8555-555555555502', '66666666-6666-4666-8666-666666666601', 1990.00, 1100.00, 10, 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?auto=format&fit=crop&w=480&q=80')
ON CONFLICT (sku) DO NOTHING;

INSERT INTO product_codes (product_id, code_value, code_type, pack_quantity, is_primary)
VALUES
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb09', 'QR-BEB-003', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb10', 'QR-BEB-004', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11', 'QR-LAC-002', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12', 'QR-LAC-003', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb13', 'QR-LAC-004', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb14', 'QR-ABA-004', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb15', 'QR-ABA-005', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb16', 'QR-SNK-002', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb17', 'QR-SNK-003', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb18', 'QR-LIM-002', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb19', 'QR-FRU-001', 'QR', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb20', 'QR-FRU-002', 'QR', 1, TRUE)
ON CONFLICT (code_value) DO NOTHING;

INSERT INTO stock_balances (warehouse_id, product_id, quantity)
VALUES
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb09', 22),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb10', 14),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11', 35),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12', 16),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb13', 28),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb14', 9),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb15', 42),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb16', 19),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb17', 26),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb18', 11),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb19', 12),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb20', 25),
    ('22222222-2222-4222-8222-222222222202', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb09', 60),
    ('22222222-2222-4222-8222-222222222202', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb13', 80),
    ('22222222-2222-4222-8222-222222222202', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb18', 40)
ON CONFLICT (warehouse_id, product_id) DO NOTHING;
