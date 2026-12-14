// Общие прайсы команды (adil: «чтобы у всех был прайс Альянса»).
// Каталог пользователя = его собственные позиции + общие прайсы (shared_prices), если такого поставщика у него нет своего.
// Используется как подзапрос: from ${CAT} c, где $1 — id пользователя.
export const CAT = `(select c.* from pcatalog c where c.owner = $1
  union all
  select c.* from pcatalog c join shared_prices s on s.owner = c.owner and s.supplier = c.supplier
  where c.owner <> $1 and not exists (select 1 from pprice_files o where o.owner = $1 and o.supplier = c.supplier))`;
