export function parseAddress(raw: unknown) {
  try {
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    const values = data?.values;
    const get = (key: string) => typeof values?.[key] === "string" ? values[key].trim().replace(/\s+/g," ") : "";
    const customerName = get("name"), city = get("city"), state = get("state"), pincode = get("in_pin_code");
    const addressLine1 = ["house_number","floor_number","tower_number","building_name","address"].map(get).filter(Boolean).join(", ");
    const landmark = get("landmark_area");
    if (!customerName || !city || !state || !get("address") || !/^[1-9]\d{5}$/.test(pincode) ||
        customerName.length > 160 || city.length > 100 || state.length > 100 ||
        addressLine1.length > 255 || landmark.length > 150) return null;
    const mobile = get("phone_number").replace(/[\s()+-]/g,"").replace(/^91(?=\d{10}$)/,"");
    if (get("phone_number") && !/^[6-9]\d{9}$/.test(mobile)) return null;
    return { customerName, city, state, pincode, addressLine1, landmark, mobile };
  } catch { return null; }
}
