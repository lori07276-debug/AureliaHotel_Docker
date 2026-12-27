INSERT INTO rooms(room_no,room_type,capacity,rate,photo) VALUES
 ('101','Deluxe Queen',2,2400,'assets/room-queen.jpg'),('102','Deluxe Queen',2,2400,'assets/room-queen.jpg'),
 ('201','Premier King',2,3400,'assets/room-king.jpg'),('202','Twin Suite',3,3800,'assets/room-twin.jpg'),
 ('301','Family Suite',4,5200,'assets/room-family.jpg'),('302','Aurelia Suite',4,7200,'assets/room-suite.jpg');
INSERT INTO guests(full_name,phone,email,address) VALUES('Sample Guest','09000000000','guest@example.com','Philippines');
INSERT INTO hotel_services(service_name,category,description,price,photo) VALUES
 ('Swedish Massage','SPA','60-minute relaxing full-body massage.',850,'assets/service-spa.jpg'),
 ('Foot Spa','SPA','Soothing foot treatment with warm towels.',450,'assets/service-spa.jpg'),
 ('Breakfast Buffet','FOOD','Hotel restaurant breakfast buffet per guest.',550,'assets/service-breakfast.jpg'),
 ('Chef''s Dinner','FOOD','Three-course dinner at the hotel restaurant.',950,'assets/service-food.jpg'),
 ('In-room Breakfast','ROOM_SERVICE','Breakfast tray delivered to your room.',450,'assets/service-breakfast.jpg'),
 ('Pool Day Access','RECREATION','Swimming pool and lounge access per guest.',300,'assets/service-pool.jpg');
INSERT INTO users(username,full_name,role,guest_id,password) VALUES ('admin','Hotel Administrator','ADMIN',NULL,'scrypt$092c39d97fd2041dda638010198df29b$5d4c3aec319b78d8c262e7e27199df6f41f6e7a8ed68c7f719fba80a421cb1fe0bcb731ff2c97031ebd3c076c8739cea63eda81712ac5a35b20a1cb384455cb7');
INSERT INTO users(username,full_name,role,guest_id,password) VALUES ('reception','Front Desk','RECEPTIONIST',NULL,'scrypt$e2ceba32b912005bd3ef02a0e60bb24a$0f1a1004f27dfa162e675e7ce541feb455ae5bfeb1b8a376b87fba12dee8d05c727f0add61eca786874ba8910d4a79e6d5a2425edd1d4e787607db5c5ef4f854');
INSERT INTO users(username,full_name,role,guest_id,password) VALUES ('guest','Sample Guest','CUSTOMER',(SELECT id FROM guests WHERE email='guest@example.com'),'scrypt$54b2d84bf79cff85c06874cc3e25a071$4e22462c11acc76e1e436fc94b2080e2ba7078c587ba1105b45c0c27d5602f69525753336502de40bba641e446a4490d3dd8059de08d2199c5f619023124e0d7');
