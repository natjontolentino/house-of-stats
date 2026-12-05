-- Pinoy Pickle Live Advanced (product 'pickle_adv', codes PPA-...): the pickleball app with a second phone (PHONE 2)
-- filming from the opposite corner, shown side by side (SPLIT). Its codes cover 2 phones by default (1 main + PHONE 2);
-- the admin page sets that when creating the code.

alter table stream_license drop constraint if exists stream_license_product_check;
alter table stream_license
  add constraint stream_license_product_check
  check (product in ('hoops', 'pickle', 'hoops_adv', 'hoops_vert', 'hoops_vert_adv', 'pickle_adv'));
