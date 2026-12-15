// Розница: витринные цены магазинов Бишкека. Это не дилерский прайс — цена розничная, оптовую уточнять у магазина.
export const RETAIL_OWNER = 0;
export const RETAIL_PREFIX = 'Розница · ';
export const isRetail = (supplier: string | null | undefined) => !!supplier && supplier.startsWith(RETAIL_PREFIX);

// Общие прайсы команды (adil: «чтобы у всех был прайс Альянса»).
// Каталог пользователя = его собственные позиции + общие прайсы (shared_prices), если такого поставщика у него нет своего.
// Плюс розничные цены магазинов (owner = 0, поставщик «Розница · сайт») — общие для всех, их собирает collector/retail.mjs.
// Используется как подзапрос: from ${CAT} c, где $1 — id пользователя.
export const CAT = `(select c.* from pcatalog c where c.owner = $1
  union all
  select c.* from pcatalog c join shared_prices s on s.owner = c.owner and s.supplier = c.supplier
  where c.owner <> $1 and not exists (select 1 from pprice_files o where o.owner = $1 and o.supplier = c.supplier)
  union all
  select c.* from pcatalog c where c.owner = ${RETAIL_OWNER} and $1::bigint <> ${RETAIL_OWNER})`;
