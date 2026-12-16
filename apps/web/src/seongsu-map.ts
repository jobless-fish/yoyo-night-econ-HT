type Coordinates = readonly [latitude: number, longitude: number];
type MapInstance = { panTo(position: object): void };
type Marker = { setMap(map: MapInstance | null): void };
type Maps = {
  LatLng: new (latitude: number, longitude: number) => object;
  Map: new (element: HTMLElement, options: { center: object; zoom: number }) => MapInstance;
  Marker: new (options: { map: MapInstance; position: object; title: string }) => Marker;
  Event: {
    addListener(marker: Marker, event: "click", handler: () => void): object;
    removeListener(listener: object): void;
  };
};

type MapsWindow = Window & { naver?: { maps: Maps }; navermap_authFailure?: () => void; yoyoNaverMapReady?: () => void };

const seongsu: Coordinates = [37.5445, 127.0559];
// Only show locations known to the demo. Registered store names are not geocoded.
const storeCoordinates = new Map<string, Coordinates>([["요요 시연 매장", seongsu]]);

export type StoreMapEntry = { store: string; element: HTMLElement };

export function createSeongsuMap() {
  const section = document.createElement("section");
  section.className = "panel seongsu-map";
  const heading = document.createElement("h2");
  heading.textContent = "성수 골목 지도";
  const status = document.createElement("p");
  status.className = "muted";
  status.setAttribute("role", "status");
  const canvas = document.createElement("div");
  canvas.className = "seongsu-map-canvas";
  canvas.setAttribute("aria-label", "성수 매장 지도");
  canvas.hidden = true;
  section.append(heading, status, canvas);

  let entries: readonly StoreMapEntry[] = [];
  let activeStore: string | undefined;
  let map: MapInstance | undefined;
  let maps: Maps | undefined;
  let failed = false;
  const markers = new Map<string, { marker: Marker; listener: object }>();

  function removeMarker(store: string) {
    const item = markers.get(store);
    if (!item) return;
    maps?.Event.removeListener(item.listener);
    item.marker.setMap(null);
    markers.delete(store);
  }

  function select(store: string, target: HTMLElement) {
    activeStore = store;
    for (const entry of entries) {
      entry.element.classList.toggle("map-selected", entry.store === store);
    }
    target.scrollIntoView({ block: "nearest" });
  }

  function sync() {
    if (!maps || !map || failed) return;
    const sdk = maps;
    const instance = map;
    const stores = new Set(entries.map(entry => entry.store).filter(store => storeCoordinates.has(store)));
    if (activeStore && !stores.has(activeStore)) activeStore = undefined;
    for (const name of markers.keys()) {
      if (!stores.has(name)) removeMarker(name);
    }
    for (const name of stores) {
      if (markers.has(name)) continue;
      const coordinates = storeCoordinates.get(name);
      if (!coordinates) continue;
      const position = new sdk.LatLng(...coordinates);
      const marker = new sdk.Marker({ map: instance, position, title: name });
      const listener = sdk.Event.addListener(marker, "click", () => {
        const entry = entries.find(item => item.store === name);
        const control = entry?.element.querySelector<HTMLButtonElement>(".map-store-button");
        if (!entry || !control) return;
        select(name, entry.element);
        control.focus({ preventScroll: true });
      });
      markers.set(name, { marker, listener });
    }

    status.textContent = stores.size ? "좌표가 등록된 매장만 표시합니다." : "지도에 표시할 매장이 아직 없어요.";
    for (const { store, element } of entries) {
      const coordinates = storeCoordinates.get(store);
      if (!coordinates) continue;
      element.classList.toggle("map-selected", store === activeStore);
      if (element.querySelector(".map-store-button")) continue;
      const button = document.createElement("button");
      button.className = "button secondary map-store-button";
      button.type = "button";
      button.textContent = "지도에서 매장 보기";
      button.setAttribute("aria-label", `${store} 지도에서 보기`);
      button.addEventListener("click", () => {
        instance.panTo(new sdk.LatLng(...coordinates));
        select(store, section);
      });
      element.append(button);
    }
  }

  const key = import.meta.env.VITE_NAVER_MAP_KEY_ID?.trim();
  if (key) {
    status.textContent = "지도를 불러오는 중이에요.";
    const mapWindow = window as MapsWindow;
    const script = document.createElement("script");
    const previousAuthFailure = mapWindow.navermap_authFailure;
    const previousReady = mapWindow.yoyoNaverMapReady;
    const timeout = window.setTimeout(fail, 8000);

    function fail() {
      failed = true;
      window.clearTimeout(timeout);
      for (const store of markers.keys()) removeMarker(store);
      for (const entry of entries) {
        entry.element.querySelector(".map-store-button")?.remove();
        entry.element.classList.remove("map-selected");
      }
      canvas.hidden = true;
      status.textContent = "지도를 불러오지 못했어요. 아래 목록은 계속 이용할 수 있어요.";
    }

    mapWindow.navermap_authFailure = fail;
    script.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(key)}&callback=yoyoNaverMapReady`;
    script.async = true;
    script.onerror = fail;
    mapWindow.yoyoNaverMapReady = () => {
      maps = mapWindow.naver?.maps;
      if (!maps || failed) { fail(); return; }
      window.clearTimeout(timeout);
      try {
        canvas.hidden = false;
        map = new maps.Map(canvas, { center: new maps.LatLng(...seongsu), zoom: 15 });
        sync();
      } catch {
        fail();
      }
    };
    document.head.append(script);
    window.addEventListener("pagehide", () => {
      window.clearTimeout(timeout);
      script.onerror = null;
      mapWindow.navermap_authFailure = previousAuthFailure;
      mapWindow.yoyoNaverMapReady = previousReady;
      for (const store of markers.keys()) removeMarker(store);
    }, { once: true });
  } else {
    status.textContent = "지도 연결 전에도 아래 목록을 이용할 수 있어요.";
  }

  return { section, update(next: readonly StoreMapEntry[]) { entries = next; sync(); } };
}
