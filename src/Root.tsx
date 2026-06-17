import "./index.css";
import { Composition } from "remotion";
import { WorldTrip } from "./WorldTrip";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="WorldTrip"
        component={WorldTrip}
        durationInFrames={600}
        fps={30}
        width={1280}
        height={720}
      />
    </>
  );
};
