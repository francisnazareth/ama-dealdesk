import { useRef, useState, type ReactNode } from "react";
import { FolderUp, Upload } from "lucide-react";
import type { SubmissionFile } from "./types";

interface BundleDropZoneProps {
  onFiles: (files: File[]) => void;
  unassignedFiles: SubmissionFile[];
  onAssign: (file: SubmissionFile, documentType: SubmissionFile["documentType"]) => void;
  error?: string;
  replacement?: ReactNode;
}

export function BundleDropZone({
  onFiles,
  unassignedFiles,
  onAssign,
  error,
  replacement,
}: BundleDropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const openPicker = () => inputRef.current?.click();

  return (
    <section>
      {replacement ?? (
        <div
          className={`bundle-drop-zone ${dragging ? "dragging" : ""}`}
          role="button"
          tabIndex={0}
          aria-label="Upload the whole broker bundle"
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openPicker();
            }
          }}
          onClick={openPicker}
          onDragEnter={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            onFiles(Array.from(event.dataTransfer.files));
          }}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            tabIndex={-1}
            aria-hidden="true"
            accept=".pdf,.docx,.xlsx,.xls,.csv,.zip"
            onChange={(event) => {
              onFiles(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
          <span className="bundle-drop-icon"><FolderUp /></span>
          <div>
            <strong>Drop the whole broker bundle here, or <u>browse</u></strong>
            <span>Supported formats: PDF, Word, Excel, CSV, ZIP · All data is processed securely · Maximum 50 MB per file</span>
          </div>
          <Upload size={19} />
        </div>
      )}
      {error && <p className="submission-inline-error" role="alert">{error}</p>}
      {unassignedFiles.length > 0 && (
        <div className="unassigned-tray">
          <div>
            <strong>Unassigned</strong>
            <span>Choose a document type for files classified below 70% confidence.</span>
          </div>
          {unassignedFiles.map((file) => (
            <div className="unassigned-file" key={file.localId}>
              <span>{file.displayName ?? file.file.name}</span>
              <select
                aria-label={`Assign ${file.displayName ?? file.file.name}`}
                defaultValue=""
                onChange={(event) =>
                  onAssign(file, event.target.value as SubmissionFile["documentType"])
                }
              >
                <option value="" disabled>Choose document type</option>
                <option value="broker_slip">Broker slip</option>
                <option value="exposure_schedule">Exposure schedule</option>
                <option value="loss_triangles">Loss triangles</option>
                <option value="cat_model_outputs">Cat model outputs</option>
                <option value="supporting">Supporting documents</option>
              </select>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
