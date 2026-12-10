export const cacheKeys = {
  dashboard:    (gymId: string, date: string) => `gym:${gymId}:dashboard:${date}`,
  paymentsAll:  (gymId: string)  => `gym:${gymId}:payments_page:allTime`,
  // Gym id is part of the key so a cache hit can never serve another gym's item.
  inventoryItem:  (gymId: string, itemId: string) => `gym:${gymId}:inventory-item:${itemId}`,
  inventorySales: (gymId: string, itemId: string) => `gym:${gymId}:inventory-sales:${itemId}`,
  // Platform-wide (not per gym): the admin-controlled announcement banner.
  platformAnnouncement: () => 'platform:announcement',
}
