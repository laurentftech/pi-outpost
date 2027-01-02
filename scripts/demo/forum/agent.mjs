/** The scripted model of the forum film: the turns of every scene played in this project (record.mts names them). */
import { scriptedModel } from "../model.mjs";

export default async (pi) => {
  const scenes = await Promise.all(JSON.parse(process.env.DEMO_SCENES).map((scene) => import(scene)));
  return scriptedModel(scenes.flatMap(({ default: { turns = [] } }) => turns))(pi);
};
