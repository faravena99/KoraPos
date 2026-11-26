-- ============================================================================
-- ITDigital POS & Warehouse Platform - Initial Reference Seed Data
-- ============================================================================
INSERT INTO branches (id, code, name, address, phone, currency_code)
VALUES (
    '11111111-1111-4111-8111-111111111101',
    'SUC-01',
    'Sucursal Central',
    'Av. Providencia 1234, Santiago',
    '+56 2 2345 6789',
    'CLP'
) ON CONFLICT (code) DO NOTHING;

INSERT INTO warehouses (id, branch_id, code, name, warehouse_type)
VALUES
    ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'SALA-01', 'Sala de Ventas', 'SALES_FLOOR'),
    ('22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111101', 'BOD-01', 'Bodega Principal', 'STORAGE')
ON CONFLICT (branch_id, code) DO NOTHING;

INSERT INTO cash_registers (id, branch_id, warehouse_id, code, name)
VALUES
    ('33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222201', 'CAJA-01', 'Caja Principal 01'),
    ('33333333-3333-4333-8333-333333333302', '11111111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222201', 'CAJA-02', 'Caja Rápida 02')
ON CONFLICT (branch_id, code) DO NOTHING;

INSERT INTO roles (id, code, name, description, is_system)
VALUES
    ('44444444-4444-4444-8444-444444444401', 'SUPER_ADMIN', 'Super Administrador', 'Acceso total a configuración, RBAC, sucursales, POS y bodega', TRUE),
    ('44444444-4444-4444-8444-444444444402', 'BRANCH_MANAGER', 'Administrador de Sucursal', 'Gestión operativa de sucursal, usuarios, catálogo e inventario', TRUE),
    ('44444444-4444-4444-8444-444444444403', 'SUPERVISOR', 'Supervisor de Caja', 'Opera caja y autoriza anulaciones, descuentos y arqueos', TRUE),
    ('44444444-4444-4444-8444-444444444404', 'CASHIER', 'Cajero', 'Apertura/cierre de turno y cobro en punto de venta', TRUE),
    ('44444444-4444-4444-8444-444444444405', 'WAREHOUSE_OPERATOR', 'Bodeguero', 'Recepción de mercadería, conteo, ajustes y traspasos de bodega', TRUE),
    ('44444444-4444-4444-8444-444444444406', 'AUDITOR', 'Auditor / Contador', 'Acceso de solo lectura a reportes, ventas, kardex y bitácora', TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO permissions (code, module, description)
VALUES
    ('pos:session:open', 'pos', 'Abrir turno de caja'),
    ('pos:session:close', 'pos', 'Cerrar turno de caja y registrar arqueo'),
    ('pos:sale:create', 'pos', 'Registrar ventas y procesar pagos en caja'),
    ('pos:sale:read', 'pos', 'Consultar historial de ventas y boletas'),
    ('pos:sale:void', 'pos', 'Anular ventas completadas'),
    ('pos:discount:apply', 'pos', 'Aplicar descuentos manuales en caja'),
    ('inventory:read', 'inventory', 'Consultar stock y kardex de inventario'),
    ('inventory:entry:create', 'inventory', 'Registrar entradas de mercadería en bodega'),
    ('inventory:adjust', 'inventory', 'Realizar ajustes de inventario y mermas'),
    ('inventory:transfer', 'inventory', 'Transferir stock entre bodegas y sala de ventas'),
    ('catalog:read', 'catalog', 'Ver catálogo de productos y códigos'),
    ('catalog:write', 'catalog', 'Crear y editar productos, categorías y precios'),
    ('users:read', 'users', 'Listar usuarios de la plataforma'),
    ('users:manage', 'users', 'Crear, editar, activar/desactivar usuarios y asignar roles'),
    ('roles:manage', 'rbac', 'Consultar y administrar roles y permisos RBAC'),
    ('audit:read', 'audit', 'Ver bitácora de auditoría de seguridad'),
    ('settings:manage', 'settings', 'Administrar configuración de plataforma y sucursal')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = 'SUPER_ADMIN'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'pos:session:open', 'pos:session:close', 'pos:sale:create', 'pos:sale:read',
    'pos:sale:void', 'pos:discount:apply',
    'inventory:read', 'inventory:entry:create', 'inventory:adjust', 'inventory:transfer',
    'catalog:read', 'catalog:write', 'users:read', 'users:manage', 'audit:read', 'settings:manage'
) WHERE r.code = 'BRANCH_MANAGER'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'pos:session:open', 'pos:session:close', 'pos:sale:create', 'pos:sale:read',
    'pos:sale:void', 'pos:discount:apply', 'inventory:read', 'catalog:read'
) WHERE r.code = 'SUPERVISOR'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'pos:session:open', 'pos:session:close', 'pos:sale:create', 'pos:sale:read', 'catalog:read'
) WHERE r.code = 'CASHIER'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'inventory:read', 'inventory:entry:create', 'inventory:adjust', 'inventory:transfer',
    'catalog:read', 'catalog:write'
) WHERE r.code = 'WAREHOUSE_OPERATOR'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'pos:sale:read', 'inventory:read', 'catalog:read', 'users:read', 'audit:read'
) WHERE r.code = 'AUDITOR'
ON CONFLICT DO NOTHING;

INSERT INTO units_of_measure (id, code, name, allows_decimal)
VALUES
    ('55555555-5555-4555-8555-555555555501', 'UN', 'Unidad', FALSE),
    ('55555555-5555-4555-8555-555555555502', 'KG', 'Kilogramo', TRUE),
    ('55555555-5555-4555-8555-555555555503', 'LT', 'Litro', TRUE),
    ('55555555-5555-4555-8555-555555555504', 'PACK', 'Pack', FALSE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO tax_rates (id, code, name, rate_percent, is_default)
VALUES
    ('66666666-6666-4666-8666-666666666601', 'IVA_19', 'IVA 19%', 19.00, TRUE),
    ('66666666-6666-4666-8666-666666666602', 'EXENTO', 'Exento 0%', 0.00, FALSE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO payment_methods (id, code, name, requires_ref)
VALUES
    ('77777777-7777-4777-8777-777777777701', 'CASH', 'Efectivo', FALSE),
    ('77777777-7777-4777-8777-777777777702', 'DEBIT_CARD', 'Tarjeta Débito', TRUE),
    ('77777777-7777-4777-8777-777777777703', 'CREDIT_CARD', 'Tarjeta Crédito', TRUE),
    ('77777777-7777-4777-8777-777777777704', 'TRANSFER', 'Transferencia', TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO categories (id, code, name)
VALUES
    ('88888888-8888-4888-8888-888888888801', 'BEB', 'Bebidas'),
    ('88888888-8888-4888-8888-888888888802', 'ABA', 'Abarrotes'),
    ('88888888-8888-4888-8888-888888888803', 'LAC', 'Lácteos'),
    ('88888888-8888-4888-8888-888888888804', 'SNK', 'Snacks y Dulces'),
    ('88888888-8888-4888-8888-888888888805', 'LIM', 'Limpieza y Hogar')
ON CONFLICT (code) DO NOTHING;

INSERT INTO brands (id, name)
VALUES
    ('99999999-9999-4999-8999-999999999901', 'Genérica Bazar'),
    ('99999999-9999-4999-8999-999999999902', 'Andina'),
    ('99999999-9999-4999-8999-999999999903', 'Colun'),
    ('99999999-9999-4999-8999-999999999904', 'Carozzi')
ON CONFLICT (name) DO NOTHING;

INSERT INTO suppliers (id, tax_id, name, contact_email, contact_phone)
VALUES (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
    '76.123.456-7',
    'Distribuidora Mayorista Central SpA',
    'pedidos@mayoristacentral.cl',
    '+56 9 8765 4321'
) ON CONFLICT (tax_id) DO NOTHING;

INSERT INTO products (id, sku, name, description, category_id, brand_id, unit_id, tax_rate_id, base_price, cost_price, min_stock, image_url)
VALUES
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01', 'BEB-001', 'Agua Mineral Sin Gas 1.5L', 'Botella PET 1.5 litros', '88888888-8888-4888-8888-888888888801', '99999999-9999-4999-8999-999999999902', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 1200.00, 650.00, 12, 'https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02', 'BEB-002', 'Bebida Cola Lata 350ml', 'Lata refrigerada 350ml', '88888888-8888-4888-8888-888888888801', '99999999-9999-4999-8999-999999999902', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 1100.00, 580.00, 24, 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03', 'LAC-001', 'Leche Entera 1L Tetra', 'Leche fluida entera UHT 1L', '88888888-8888-4888-8888-888888888803', '99999999-9999-4999-8999-999999999903', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 1350.00, 890.00, 15, 'https://images.unsplash.com/photo-1550583724-b2692b85b150?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04', 'ABA-001', 'Fideos Spaghetti N°5 400g', 'Pasta de sémola de trigo', '88888888-8888-4888-8888-888888888802', '99999999-9999-4999-8999-999999999904', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 1290.00, 740.00, 10, 'https://images.unsplash.com/photo-1551462147-37885acc36f1?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05', 'ABA-002', 'Arroz Grado 1 1Kg', 'Bolsa 1 kilogramo', '88888888-8888-4888-8888-888888888802', '99999999-9999-4999-8999-999999999904', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 1890.00, 1150.00, 10, 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb06', 'SNK-001', 'Papas Fritas Corte Americano 130g', 'Bolsa snack salado', '88888888-8888-4888-8888-888888888804', '99999999-9999-4999-8999-999999999901', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 2190.00, 1200.00, 8, 'https://images.unsplash.com/photo-1566478989037-eec170784d0b?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb07', 'LIM-001', 'Detergente Líquido 3L', 'Bidón ropa color 3 litros', '88888888-8888-4888-8888-888888888805', '99999999-9999-4999-8999-999999999901', '55555555-5555-4555-8555-555555555501', '66666666-6666-4666-8666-666666666601', 6490.00, 4100.00, 5, 'https://images.unsplash.com/photo-1610557892470-55d9e80c0bce?auto=format&fit=crop&w=480&q=80'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb08', 'ABA-003', 'Pan Hallulla Fresco (Kg)', 'Venta por peso en caja', '88888888-8888-4888-8888-888888888802', '99999999-9999-4999-8999-999999999901', '55555555-5555-4555-8555-555555555502', '66666666-6666-4666-8666-666666666601', 2100.00, 1100.00, 5, 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=480&q=80')
ON CONFLICT (sku) DO NOTHING;

INSERT INTO product_codes (product_id, code_value, code_type, pack_quantity, is_primary)
VALUES
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01', '7801610001011', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01', 'QR-BEB-001', 'QR', 1, FALSE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02', '7801610001028', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02', 'QR-BEB-002', 'QR', 1, FALSE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03', '7802900002015', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03', 'QR-LAC-001', 'QR', 1, FALSE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04', '7802575003019', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04', 'QR-ABA-001', 'QR', 1, FALSE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05', '7802575003026', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05', 'QR-ABA-002', 'QR', 1, FALSE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb06', '7809990004012', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb06', 'QR-SNK-001', 'QR', 1, FALSE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb07', '7809990005019', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb07', 'QR-LIM-001', 'QR', 1, FALSE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb08', 'QR-ABA-003', 'QR', 1, TRUE)
ON CONFLICT (code_value) DO NOTHING;

INSERT INTO stock_balances (warehouse_id, product_id, quantity)
VALUES
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01', 40),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02', 60),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03', 30),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04', 25),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05', 20),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb06', 18),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb07', 4),
    ('22222222-2222-4222-8222-222222222201', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb08', 15),
    ('22222222-2222-4222-8222-222222222202', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01', 120),
    ('22222222-2222-4222-8222-222222222202', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02', 200),
    ('22222222-2222-4222-8222-222222222202', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb07', 24)
ON CONFLICT (warehouse_id, product_id) DO NOTHING;
