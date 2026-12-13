import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { formatCoordinates, isValidCoordinatePair } from '../services/addressCoordinates.js'

const DEFAULT_CENTER = [27.2152, 77.9426]
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

export default function LocationPicker({ t, latitude, longitude, onCoordinatesChange, disabled = false }) {
  const mapElementRef = useRef(null)
  const mapRef = useRef(null)
  const markerRef = useRef(null)
  const onCoordinatesChangeRef = useRef(onCoordinatesChange)
  const [loading, setLoading] = useState(false)
  const [locationError, setLocationError] = useState('')

  useEffect(() => {
    onCoordinatesChangeRef.current = onCoordinatesChange
  }, [onCoordinatesChange])

  useEffect(() => {
    if (!mapElementRef.current) return undefined

    const map = L.map(mapElementRef.current).setView(DEFAULT_CENTER, 13)
    L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: `<a href="https://www.openstreetmap.org/copyright">${t.mapAttribution}</a>`,
    }).addTo(map)
    map.on('click', (event) => {
      onCoordinatesChangeRef.current(event.latlng.lat, event.latlng.lng)
      setLocationError('')
    })
    mapRef.current = map

    return () => {
      map.remove()
      mapRef.current = null
      markerRef.current = null
    }
  }, [t.mapAttribution])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !isValidCoordinatePair(latitude, longitude) || latitude === null) {
      if (map && markerRef.current) {
        markerRef.current.remove()
        markerRef.current = null
      }
      return
    }

    const point = [latitude, longitude]
    if (!markerRef.current) {
      markerRef.current = L.marker(point, {
        draggable: true,
        icon: L.divIcon({
          className: 'location-picker-marker-icon',
          html: '<span class="location-picker-marker"></span>',
          iconSize: [48, 48],
          iconAnchor: [24, 24],
        }),
      }).addTo(map)
      markerRef.current.on('dragend', (event) => {
        const position = event.target.getLatLng()
        onCoordinatesChangeRef.current(position.lat, position.lng)
        setLocationError('')
      })
    } else {
      markerRef.current.setLatLng(point)
    }

    map.setView(point, Math.max(map.getZoom(), 16))
  }, [latitude, longitude])

  const useCurrentLocation = () => {
    setLocationError('')
    if (!navigator.geolocation) {
      setLocationError(t.locationUnsupported)
      return
    }

    setLoading(true)
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          onCoordinatesChange(coords.latitude, coords.longitude)
          setLocationError('')
          setLoading(false)
        },
        (error) => {
          const message = error.code === error.PERMISSION_DENIED
            ? t.locationPermissionDenied
            : error.code === error.TIMEOUT
              ? t.locationTimeout
              : t.locationUnavailable
          setLocationError(message)
          setLoading(false)
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
      )
    } catch {
      setLocationError(t.locationUnavailable)
      setLoading(false)
    }
  }

  const clearPin = () => {
    onCoordinatesChange(null, null)
    setLocationError('')
  }

  const coordinates = formatCoordinates(latitude, longitude)

  return (
    <div className="location-picker">
      <div className="location-picker-actions">
        <button className="secondary-button location-picker-current" type="button" onClick={useCurrentLocation} disabled={disabled || loading}>
          {loading ? t.locationLoading : t.useCurrentLocation}
        </button>
        {coordinates && <button className="text-button location-picker-clear" type="button" onClick={clearPin} disabled={disabled}>{t.clearPin}</button>}
      </div>
      {locationError && <p className="location-picker-message" role="alert">{locationError}</p>}
      <p className="location-picker-help">{t.locationPickerHelp}</p>
      <div className="location-picker-map" ref={mapElementRef} role="application" aria-label={t.locationMapLabel} />
      {coordinates && <p className="location-picker-coordinates" aria-live="polite">{coordinates}</p>}
    </div>
  )
}
