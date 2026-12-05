import ClassicApp from "./ClassicApp";
import BattleV2 from "./v2/BattleV2";

// ?classic keeps the original layout reachable as a fallback.
const classic = new URLSearchParams(window.location.search).has("classic");

export default function App() {
  return classic ? <ClassicApp /> : <BattleV2 />;
}
