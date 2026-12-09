import { Address } from './address.model.js';
import { ApiError } from '../../utils/ApiError.js';

export class AddressService {
  /**
   * Get User Saved Addresses
   */
  static async getUserAddresses(userId) {
    return await Address.find({ user: userId }).sort({ isDefault: -1, createdAt: -1 }).lean();
  }

  /**
   * Add New Delivery Address (Enforcing 5-Address Limit)
   */
  static async addAddress(userId, data) {
    const existingCount = await Address.countDocuments({ user: userId });
    if (existingCount >= 5) {
      throw ApiError.badRequest('Address limit reached: You can save a maximum of 5 delivery addresses.');
    }

    // If marked default or this is the first address, clear existing defaults
    const shouldBeDefault = data.isDefault || existingCount === 0;
    if (shouldBeDefault) {
      await Address.updateMany({ user: userId }, { isDefault: false });
    }

    const address = new Address({
      user: userId,
      name: data.name.trim(),
      mobile: data.mobile.trim(),
      pincode: data.pincode.trim(),
      house: data.house.trim(),
      street: data.street.trim(),
      landmark: data.landmark || '',
      city: data.city.trim(),
      state: data.state.trim(),
      type: data.type || 'Home',
      isDefault: shouldBeDefault,
      coordinates: data.coordinates || {}
    });

    await address.save();
    return address;
  }

  /**
   * Update Delivery Address
   */
  static async updateAddress(userId, addressId, updateData) {
    const address = await Address.findOne({ _id: addressId, user: userId });
    if (!address) throw ApiError.notFound('Address not found.');

    if (updateData.isDefault) {
      await Address.updateMany({ user: userId }, { isDefault: false });
      address.isDefault = true;
    }

    if (updateData.name) address.name = updateData.name.trim();
    if (updateData.mobile) address.mobile = updateData.mobile.trim();
    if (updateData.pincode) address.pincode = updateData.pincode.trim();
    if (updateData.house) address.house = updateData.house.trim();
    if (updateData.street) address.street = updateData.street.trim();
    if (updateData.landmark !== undefined) address.landmark = updateData.landmark;
    if (updateData.city) address.city = updateData.city.trim();
    if (updateData.state) address.state = updateData.state.trim();
    if (updateData.type) address.type = updateData.type;
    if (updateData.coordinates) address.coordinates = updateData.coordinates;

    await address.save();
    return address;
  }

  /**
   * Delete Delivery Address
   */
  static async deleteAddress(userId, addressId) {
    const address = await Address.findOneAndDelete({ _id: addressId, user: userId });
    if (!address) throw ApiError.notFound('Address not found.');

    // If deleted address was default, promote next address to default if any exists
    if (address.isDefault) {
      const nextAddr = await Address.findOne({ user: userId }).sort({ createdAt: -1 });
      if (nextAddr) {
        nextAddr.isDefault = true;
        await nextAddr.save();
      }
    }

    return { message: 'Address removed successfully.' };
  }

  /**
   * Set Address as Default
   */
  static async setDefaultAddress(userId, addressId) {
    const address = await Address.findOne({ _id: addressId, user: userId });
    if (!address) throw ApiError.notFound('Address not found.');

    await Address.updateMany({ user: userId }, { isDefault: false });
    address.isDefault = true;
    await address.save();

    return address;
  }

  /**
   * Reverse Geocode GPS Coordinates to Structured Address Details
   */
  static async reverseGeocode(rawLat, rawLng) {
    const lat = Number(rawLat);
    const lng = Number(rawLng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw ApiError.badRequest('Valid latitude and longitude coordinates are required.');
    }

    const fallback = {
      lat,
      lng,
      house: '',
      street: '',
      landmark: '',
      city: '',
      state: '',
      pincode: '',
      label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`
    };

    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&addressdetails=1`;
      const response = await fetch(url, {
        headers: {
          'Accept-Language': 'en',
          'User-Agent': 'GroveMarketplace/1.0'
        },
        signal: AbortSignal.timeout(6000)
      });

      if (!response.ok) {
        return fallback;
      }

      const data = await response.json();
      const addr = data?.address || {};

      const houseParts = [addr.house_number, addr.building, addr.amenity, addr.shop, addr.office, addr.residential].filter(Boolean);
      const streetParts = [addr.road, addr.neighbourhood, addr.suburb, addr.quarter, addr.village].filter(Boolean);
      const city = addr.city || addr.town || addr.municipality || addr.state_district || addr.county || addr.village || '';
      const state = addr.state || '';
      const rawPin = String(addr.postcode || '').replace(/\D/g, '');
      const pincode = rawPin.length >= 6 ? rawPin.slice(0, 6) : '';
      const landmark = addr.suburb || addr.neighbourhood || addr.quarter || '';

      if (houseParts.length === 0 && data.name && data.name !== city && !streetParts.includes(data.name)) {
        houseParts.push(data.name);
      }

      const labelParts = [addr.suburb || addr.neighbourhood || streetParts[0], city, state].filter(Boolean);

      return {
        lat,
        lng,
        house: houseParts.join(', '),
        street: [...new Set(streetParts)].join(', '),
        landmark,
        city,
        state,
        pincode,
        label: labelParts.length > 0 ? labelParts.join(', ') : (data.display_name || fallback.label)
      };
    } catch {
      return fallback;
    }
  }
}

