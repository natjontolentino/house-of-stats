-- Pinoy Hoops Live Vertical Advanced (product 'hoops_vert_adv', codes PVA-...): the 9:16 vertical app with camera
-- phones (multi-camera). Like Advanced, its codes cover 3 phones by default (1 main + 2 camera phones); the admin
-- page sets that when creating the code.

alter table stream_license drop constraint if exists stream_license_product_check;
alter table stream_license
  add constraint stream_license_product_check
  check (product in ('hoops', 'pickle', 'hoops_adv', 'hoops_vert', 'hoops_vert_adv'));
