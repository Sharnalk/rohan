import { readZones, writeZones } from "../../operations/zones";
import { ImageStage } from "../components/image-stage";
import { AddZoneButton, ZonePicker } from "../components/zone-picker";
import { t } from "../../i18n";
import type { EditorProps } from ".";

/** Draw the part of the image to keep. Drawing again replaces it. */
export function CropEditor({ files, options, setOption }: EditorProps) {
  const zones = readZones(options);
  return (
    <div className="grid gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="caption">{t("Glissez sur l'image pour dessiner la partie à garder")}</h2>
        {zones.length === 0 && <AddZoneButton onAdd={() => setOption("zones", writeZones([{ x: 0.1, y: 0.1, width: 0.8, height: 0.8 }]))} />}
      </div>
      <ImageStage file={files[0]!}>
        <ZonePicker zones={zones} onChange={(changed) => setOption("zones", writeZones(changed.slice(-1)))} look="crop" />
      </ImageStage>
    </div>
  );
}
