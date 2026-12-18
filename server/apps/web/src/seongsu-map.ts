type Coordinates = readonly [latitude: number, longitude: number];
type MapInstance = { panTo(position: object): void };
type Marker = { setMap(map: MapInstance | null): void };
type Maps = {
  LatLng: new (latitude: number, longitude: number) => object;
  Map: new (element: HTMLElement, options: { center: object; level: number }) => MapInstance;
  Marker: new (options: { map: MapInstance; position: object; title: string }) => Marker;
  CustomOverlay: new (options: { map: MapInstance; position: object; content: HTMLElement; zIndex: number }) => Marker;
  load(callback: () => void): void;
  event: {
    addListener(target: Marker | MapInstance, event: "click" | "tilesloaded", handler: () => void): void;
    removeListener(target: Marker | MapInstance, event: "click" | "tilesloaded", handler: () => void): void;
  };
};

type StoreMarker = { marker: Marker; listener: () => void; overlay?: Marker; pin?: HTMLButtonElement };

type MapsWindow = Window & { kakao?: { maps: Maps } };

const seongsu: Coordinates = [37.5445, 127.0559];
// Only show locations known to the demo. Registered store names are not geocoded.
const storeCoordinates = new Map<string, Coordinates>([["요요 시연 매장", seongsu]]);

export type StoreMapEntry = {
  store: string;
  element: HTMLElement;
  icon?: string;
  onSelect?: () => void;
};

export function createSeongsuMap(showGuestLocation: boolean, onAvailability?: (ready: boolean) => void) {
  const section = document.createElement("section");
  section.className = "panel seongsu-map";
  const heading = document.createElement("h2");
  heading.textContent = showGuestLocation ? "성수 골목 지도" : "성수 매장 현황";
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
  let locationMarker: Marker | undefined;
  const markers = new Map<string, StoreMarker>();

  function removeMarker(store: string) {
    const item = markers.get(store);
    if (!item) return;
    maps?.event.removeListener(item.marker, "click", item.listener);
    item.marker.setMap(null);
    item.overlay?.setMap(null);
    markers.delete(store);
  }

  function highlight(store: string) {
    activeStore = store;
    for (const entry of entries) {
      if (!showGuestLocation) entry.element.classList.toggle("map-selected", entry.store === store && !entry.element.hidden);
    }
    for (const [name, { pin }] of markers) pin?.setAttribute("aria-pressed", String(name === store));
  }

  function sync() {
    if (!maps || !map || failed) return;
    const sdk = maps;
    const instance = map;
    const stores = new Set(entries.map(entry => entry.store).filter(store => storeCoordinates.has(store)));
    if (!activeStore || !entries.some(entry => entry.store === activeStore)) {
      activeStore = showGuestLocation
        ? entries.find(entry => !entry.element.hidden)?.store
        : undefined;
    }
    for (const name of markers.keys()) {
      if (!stores.has(name)) removeMarker(name);
    }
    for (const name of stores) {
      const firstEntry = () => entries.find(item => item.store === name && item.element.classList.contains("offer-selected")) ??
        entries.find(item => item.store === name && !item.element.hidden) ??
        entries.find(item => item.store === name);
      if (markers.has(name)) continue;
      const coordinates = storeCoordinates.get(name);
      if (!coordinates) continue;
      const position = new sdk.LatLng(...coordinates);
      const marker = new sdk.Marker({ map: instance, position, title: name });
      const listener = () => {
        const entry = firstEntry();
        if (!entry) return;
        highlight(name);
        if (entry.onSelect) entry.onSelect();
        else entry.element.scrollIntoView({ block: "nearest" });
        entry.element.querySelector<HTMLButtonElement>(".map-store-button")?.focus({ preventScroll: true });
      };
      sdk.event.addListener(marker, "click", listener);
      const item: StoreMarker = { marker, listener };
      const icon = firstEntry()?.icon;
      if (showGuestLocation && icon) {
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "map-capacity-pin map-food-pin";
        const image = document.createElement("img");
        image.src = icon;
        image.alt = "";
        pin.append(image);
        pin.setAttribute("aria-label", `${name} 자리 선택`);
        pin.setAttribute("aria-pressed", String(name === activeStore));
        pin.addEventListener("click", listener);
        item.pin = pin;
        item.overlay = new sdk.CustomOverlay({ map: instance, position, content: pin, zIndex: 2 });
      }
      markers.set(name, item);
    }

    for (const [name, { pin }] of markers) pin?.setAttribute("aria-pressed", String(name === activeStore));
    status.textContent = stores.size ? "좌표가 등록된 매장만 표시합니다." : "지도에 표시할 매장이 아직 없어요.";
    for (const { store, element, onSelect } of entries) {
      const coordinates = storeCoordinates.get(store);
      if (!coordinates) continue;
      if (!showGuestLocation) element.classList.toggle("map-selected", store === activeStore && !element.hidden);
      if (element.querySelector(".map-store-button")) continue;
      const button = document.createElement("button");
      button.className = "button secondary map-store-button";
      button.type = "button";
      button.textContent = "지도에서 매장 보기";
      button.setAttribute("aria-label", `${store} 지도에서 보기`);
      button.addEventListener("click", () => {
        onSelect?.();
        instance.panTo(new sdk.LatLng(...coordinates));
        highlight(store);
        section.scrollIntoView({ block: "nearest" });
      });
      element.append(button);
    }
  }

  const key = import.meta.env.VITE_KAKAO_MAP_JS_KEY?.trim();
  if (key) {
    status.textContent = "지도를 불러오는 중이에요.";
    const script = document.createElement("script");
    const timeout = window.setTimeout(fail, 8000);
    let loadingMap: MapInstance | undefined;
    let closed = false;

    function stopLoading() {
      window.clearTimeout(timeout);
      if (loadingMap) maps?.event.removeListener(loadingMap, "tilesloaded", ready);
      loadingMap = undefined;
    }

    function fail() {
      failed = true;
      stopLoading();
      canvas.hidden = true;
      status.textContent = "지도를 불러오지 못했어요. 아래 목록은 계속 이용할 수 있어요.";
      onAvailability?.(false);
    }

    function ready() {
      if (closed || failed) return;
      map = loadingMap;
      stopLoading();
      onAvailability?.(true);
      sync();
      if (showGuestLocation) addLocationControl();
    }

    function addLocationControl() {
      const sdk = maps;
      const instance = map;
      if (!sdk || !instance) return;
      const controls = document.createElement("div");
      controls.className = "map-location-controls";
      const locate = document.createElement("button");
      locate.className = "button secondary";
      locate.type = "button";
      locate.textContent = "내 위치 보기";
      const message = document.createElement("span");
      message.className = "muted";
      message.setAttribute("role", "status");
      controls.append(locate, message);
      canvas.before(controls);

      locate.addEventListener("click", () => {
        if (!navigator.geolocation) {
          message.textContent = "이 브라우저에서는 위치를 확인할 수 없어요.";
          return;
        }
        locate.disabled = true;
        message.textContent = "현재 위치를 확인하는 중이에요.";
        navigator.geolocation.getCurrentPosition(({ coords }) => {
          if (closed) return;
          try {
            const position = new sdk.LatLng(coords.latitude, coords.longitude);
            const dot = document.createElement("span");
            dot.className = "map-user-location";
            dot.setAttribute("role", "img");
            dot.setAttribute("aria-label", "내 위치");
            const marker = new sdk.CustomOverlay({ map: instance, position, content: dot, zIndex: 3 });
            locationMarker?.setMap(null);
            locationMarker = marker;
            instance.panTo(position);
            message.textContent = "지도에 내 위치를 표시했어요.";
          } catch {
            message.textContent = "지도에 위치를 표시하지 못했어요. 다시 시도해 주세요.";
          } finally {
            locate.disabled = false;
          }
        }, error => {
          if (closed) return;
          message.textContent = error.code === error.PERMISSION_DENIED
            ? "브라우저에서 위치 권한을 허용한 뒤 다시 시도해 주세요."
            : "현재 위치를 확인하지 못했어요. 다시 시도해 주세요.";
          locate.disabled = false;
        }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
      });
    }

    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false`;
    script.async = true;
    script.onerror = fail;
    script.onload = () => {
      const sdk = (window as MapsWindow).kakao?.maps;
      if (closed || failed) return;
      if (!sdk?.load) { fail(); return; }
      sdk.load(() => {
        if (closed || failed) return;
        maps = sdk;
        try {
          canvas.hidden = false;
          loadingMap = new sdk.Map(canvas, { center: new sdk.LatLng(...seongsu), level: 4 });
          sdk.event.addListener(loadingMap, "tilesloaded", ready);
        } catch {
          fail();
        }
      });
    };
    document.head.append(script);
    window.addEventListener("pagehide", () => {
      closed = true;
      stopLoading();
      script.onload = null;
      script.onerror = null;
      locationMarker?.setMap(null);
      for (const store of markers.keys()) removeMarker(store);
    }, { once: true });
  } else {
    status.textContent = "지도 연결 전에도 아래 목록을 이용할 수 있어요.";
  }

  return { section, highlight, update(next: readonly StoreMapEntry[]) { entries = next; sync(); } };
}
