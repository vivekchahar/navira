export async function saveProductUnitsAndAvailability({
  productId,
  units,
  isAvailable,
  saveUnits,
  saveAvailability,
}) {
  const savedUnits = await saveUnits(productId, units)

  try {
    const savedProduct = await saveAvailability(productId, isAvailable)
    return { savedUnits, savedProduct, availabilityError: null }
  } catch (availabilityError) {
    return { savedUnits, savedProduct: null, availabilityError }
  }
}
