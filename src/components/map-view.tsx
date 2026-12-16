"use client";

import { defineComponent } from "@openuidev/react-lang";
import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import "leaflet/dist/leaflet.css";

const label = z.string().trim().min(1).max(100);
const markerColors: Record<string, string> = {
  ink: "#3d3a34", muted: "#8a8578", blue: "#2f6fbf", orange: "#d9730d",
  green: "#3d8a4f", purple: "#7c53a5", teal: "#1f8a80", rose: "#c94f6d",
};

export const mapMarkers = z.array(z.strictObject({
  lat: z.number().min(-85).max(85),
  lon: z.number().min(-180).max(180),
  label: z.string().trim().min(1).max(60).optional(),
  color: z.enum(["ink", "muted", "blue", "orange", "green", "purple", "teal", "rose"]).optional(),
})).max(24);

const mapProps = z.object({
  title: label,
  centerLat: z.number().min(-85).max(85),
  centerLon: z.number().min(-180).max(180),
  zoom: z.number().min(2).max(18),
  markers: mapMarkers.optional(),
});

// Real OpenStreetMap tiles; the model supplies only numbers and labels, never URLs.
export const MapView = defineComponent({
  name: "MapView",
  description: "Real interactive map (OpenStreetMap, needs internet) that the user can pan and zoom. Use when geography itself is the subject: locations, routes, distances, why a place matters. You give real-world coordinates: centerLat/centerLon for the initial view, zoom from 2 (continent) to 18 (streets), and up to 24 markers with lat/lon, a short label and a color (ink, muted, blue, orange, green, purple, teal, rose). Coordinates must be real: check the sign of latitude and longitude. Marker positions may be expressions of slider or choice variables, e.g. to move a route or compare places.",
  props: mapProps,
  component: function MapViewContainer({ props }) {
    const id = useId();
    const hostRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<import("leaflet").Map | null>(null);
    const layerRef = useRef<import("leaflet").LayerGroup | null>(null);
    const [ready, setReady] = useState(false);
    const valid = mapProps.safeParse(props);
    const data = valid.success ? valid.data : undefined;

    useEffect(() => {
      if (!hostRef.current || mapRef.current) return;
        let disposed = false;
        void import("leaflet").then((L) => {
          if (disposed || !hostRef.current) return;
          const map = L.map(hostRef.current, { scrollWheelZoom: false, attributionControl: true });
          L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: "&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors",
            maxZoom: 19,
          }).addTo(map);
          layerRef.current = L.layerGroup().addTo(map);
          mapRef.current = map;
          setReady(true);
        });
        return () => {
          disposed = true;
          mapRef.current?.remove();
          mapRef.current = null;
          layerRef.current = null;
        };
    }, []);

    useEffect(() => {
      const map = mapRef.current;
      const layer = layerRef.current;
      if (!map || !layer || !data) return;
      map.setView([data.centerLat, data.centerLon], data.zoom);
      layer.clearLayers();
      void import("leaflet").then((L) => {
        if (layerRef.current !== layer) return;
        for (const marker of data.markers ?? []) {
          const fill = markerColors[marker.color ?? "orange"] ?? markerColors.orange;
          const label = document.createElement("span");
          label.textContent = marker.label ?? "";
          L.circleMarker([marker.lat, marker.lon], {
            radius: 7, color: fill, fillColor: fill, fillOpacity: 0.65, weight: 2,
          }).bindTooltip(label, { permanent: true, direction: "top", offset: [0, -8], className: "map-marker-label" })
            .addTo(layer);
        }
      });
    }, [data, ready]);

    return <figure className="map-view" aria-label={`${props.title}: interactive map`}>
      <figcaption className="map-title">{props.title}</figcaption>
      <div ref={hostRef} className="map-host" key={id} />
      {!data && <p className="map-fallback">Map data is incomplete.</p>}
    </figure>;
  },
});
