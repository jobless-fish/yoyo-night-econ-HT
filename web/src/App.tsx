import Prototype from "./Prototype";

// 폰 모양 틀 없이 웹 화면에 바로 띄운다: 폰에서는 화면 가득, PC에서는 가운데에 폰 폭으로.
export default function App() {
  return (
    <div className="web-shell">
      <Prototype />
    </div>
  );
}
