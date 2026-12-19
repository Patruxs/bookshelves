import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Text } from "@astryxdesign/core/Text";
import { ArrowLeft, MoveHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { EventBus, LinkTarget, PDFLinkService, PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import type { PDFViewerOptions } from "pdfjs-dist/types/web/pdf_viewer";
import "pdfjs-dist/web/pdf_viewer.css";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { LoadErrorState } from "../components/LoadingState";
import { PageFrame } from "../components/PageFrame";
import { assetUrl } from "../lib/data";
import { useDocumentTitle } from "../lib/hooks";
import { useLibrary } from "../lib/library";
import { assetName, isReaderAvailable, readerFileUrl } from "../lib/reader";
import { loadReadingPosition, saveReadingPosition, type ReadingPosition } from "../lib/readingProgress";
import { bookPath } from "../lib/routes";
import type { Book } from "../lib/types";
import "./reader.css";

GlobalWorkerOptions.workerSrc = workerUrl;

const DEFAULT_SCALE = "auto";
const FIT_WIDTH_SCALE = "page-width";
const SAVE_DELAY_MS = 300;
const RANGE_CHUNK_BYTES = 262144;
const FULL_LOAD_MAX_BYTES = 64 * 1024 * 1024;

type Phase = "loading" | "ready" | "error";

interface ViewLocation {
  pageNumber: number;
}

interface Anchor {
  page: number;
  x: number;
  y: number;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

async function fileSize(url: string, signal: AbortSignal): Promise<number> {
  const response = await fetch(url, { method: "HEAD", signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return Number(response.headers.get("Content-Length")) || 0;
}

export function ReaderPage() {
  const { id = "" } = useParams();
  const { status, findBook } = useLibrary();
  const book = findBook(decodeURIComponent(id));
  const pdfUrl = book?.downloads.pdf ?? "";
  useDocumentTitle(book ? book.title : "Reader");

  if (status === "error") {
    return (
      <PageFrame>
        <LoadErrorState />
      </PageFrame>
    );
  }

  if (status === "loading") {
    return (
      <div className="reader">
        <ProgressBar label="Loading library" isLabelHidden isIndeterminate />
      </div>
    );
  }

  if (!book || !pdfUrl || !isReaderAvailable) {
    return (
      <PageFrame>
        <EmptyState
          title={book ? "This book cannot be read online" : "Book not found"}
          description={book ? "Download the book to read it." : "This book may have been moved or renamed."}
          actions={
            <Button
              label={book ? "Back to the book" : "Browse the library"}
              variant="primary"
              href={book ? bookPath(book.id) : "/browse"}
            />
          }
        />
      </PageFrame>
    );
  }

  return <PdfReader key={pdfUrl} book={book} pdfUrl={pdfUrl} />;
}

function PdfReader({ book, pdfUrl }: { book: Book; pdfUrl: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<PDFViewer | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const fileUrl = readerFileUrl(pdfUrl);
  const positionKey = assetName(pdfUrl);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const container = document.createElement("div");
    container.className = "reader-scroll";
    container.tabIndex = 0;
    const pagesElement = document.createElement("div");
    pagesElement.className = "pdfViewer";
    container.append(pagesElement);
    stage.append(container);

    const lifetime = new AbortController();
    const eventBus = new EventBus();
    const linkService = new PDFLinkService({
      eventBus,
      externalLinkTarget: LinkTarget.BLANK,
      externalLinkRel: "noopener noreferrer nofollow"
    });
    const viewerOptions: PDFViewerOptions & { abortSignal: AbortSignal } = {
      container,
      viewer: pagesElement,
      eventBus,
      linkService,
      imageResourcesPath: assetUrl("pdfjs/images/"),
      abortSignal: lifetime.signal
    };
    const viewer = new PDFViewer(viewerOptions);
    linkService.setViewer(viewer);
    viewerRef.current = viewer;

    const stored = loadReadingPosition(positionKey);
    let anchor: Anchor | null = null;
    let anchorScale = 0;
    let anchorHeight = 0;
    let pending: ReadingPosition | null = null;
    let saveTimer = 0;
    let loadingTask: ReturnType<typeof getDocument> | null = null;

    const flush = () => {
      window.clearTimeout(saveTimer);
      if (!pending) return;
      saveReadingPosition(positionKey, pending);
      pending = null;
    };
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const pageBox = (page: number): Box | null => {
      const pageElement: HTMLElement | undefined = viewer.getPageView(page - 1)?.div;
      if (!pageElement) return null;
      const pageRect = pageElement.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      if (!pageRect.width || !pageRect.height) return null;
      return {
        left: pageRect.left - containerRect.left + container.scrollLeft,
        top: pageRect.top - containerRect.top + container.scrollTop,
        width: pageRect.width,
        height: pageRect.height
      };
    };
    const scrollToAnchor = () => {
      const box = anchor ? pageBox(anchor.page) : null;
      if (!anchor || !box) return;
      anchorHeight = pagesElement.offsetHeight;
      container.scrollLeft = box.left + anchor.x * box.width;
      container.scrollTop = box.top + anchor.y * box.height;
    };
    const holdAnchor = () => {
      const held = anchor;
      scrollToAnchor();
      viewer.update();
      const scaleValue = viewer.currentScaleValue;
      if (!Number.isNaN(Number(scaleValue))) return;
      const scale = viewer.currentScale;
      viewer.currentScaleValue = scaleValue;
      if (viewer.currentScale === scale) return;
      anchor = held;
      scrollToAnchor();
      viewer.update();
    };
    const hasLayoutShifted = () =>
      anchor !== null && viewer.currentScale === anchorScale && pagesElement.offsetHeight !== anchorHeight;

    const layoutObserver = new ResizeObserver(() => {
      if (hasLayoutShifted()) holdAnchor();
    });
    layoutObserver.observe(pagesElement);

    document.addEventListener("visibilitychange", flushWhenHidden, { signal: lifetime.signal });
    window.addEventListener("pagehide", flush, { signal: lifetime.signal });

    eventBus.on("pagesinit", () => {
      if (stored && stored.anchorPage <= viewer.pagesCount) {
        viewer.currentScaleValue = stored.scale;
        anchor = { page: stored.anchorPage, x: stored.x, y: stored.y };
        anchorScale = viewer.currentScale;
        scrollToAnchor();
      } else {
        viewer.currentScaleValue = DEFAULT_SCALE;
      }
      setPages(viewer.pagesCount);
      setPage(viewer.currentPageNumber);
      setPhase("ready");
      container.focus({ preventScroll: true });
    });

    eventBus.on("pagechanging", ({ pageNumber }: { pageNumber: number }) => {
      setPage(pageNumber);
    });

    eventBus.on("updateviewarea", ({ location }: { location: ViewLocation }) => {
      if (hasLayoutShifted()) {
        holdAnchor();
        return;
      }
      const box = pageBox(location.pageNumber);
      if (!box) return;
      anchor = {
        page: location.pageNumber,
        x: (container.scrollLeft - box.left) / box.width,
        y: (container.scrollTop - box.top) / box.height
      };
      anchorScale = viewer.currentScale;
      anchorHeight = pagesElement.offsetHeight;
      pending = {
        page: viewer.currentPageNumber,
        pages: viewer.pagesCount,
        anchorPage: anchor.page,
        x: anchor.x,
        y: anchor.y,
        scale: viewer.currentScaleValue,
        updatedAt: Date.now()
      };
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(flush, SAVE_DELAY_MS);
    });

    const open = async () => {
      const size = await fileSize(fileUrl, lifetime.signal);
      if (lifetime.signal.aborted) return;
      const isPartialLoad = size <= 0 || size > FULL_LOAD_MAX_BYTES;
      loadingTask = getDocument({
        url: fileUrl,
        cMapUrl: assetUrl("pdfjs/cmaps/"),
        cMapPacked: true,
        standardFontDataUrl: assetUrl("pdfjs/standard_fonts/"),
        wasmUrl: assetUrl("pdfjs/wasm/"),
        iccUrl: assetUrl("pdfjs/iccs/"),
        rangeChunkSize: RANGE_CHUNK_BYTES,
        disableAutoFetch: isPartialLoad,
        disableStream: isPartialLoad
      });
      const pdfDocument = await loadingTask.promise;
      if (lifetime.signal.aborted) return;
      viewer.setDocument(pdfDocument);
      linkService.setDocument(pdfDocument, null);
    };
    open().catch(() => {
      if (!lifetime.signal.aborted) setPhase("error");
    });

    return () => {
      flush();
      lifetime.abort();
      layoutObserver.disconnect();
      viewerRef.current = null;
      viewer.setDocument(null);
      linkService.setDocument(null, null);
      void loadingTask?.destroy();
      container.remove();
    };
  }, [fileUrl, positionKey]);

  const withViewer = (action: (viewer: PDFViewer) => void) => {
    const viewer = viewerRef.current;
    if (!viewer || phase !== "ready") return;
    action(viewer);
    viewer.update();
  };

  const isReady = phase === "ready";

  return (
    <div className="reader">
      <header className="reader-bar">
        <IconButton
          label="Back to the book"
          tooltip="Back to the book"
          icon={<Icon icon={ArrowLeft} />}
          variant="ghost"
          size="md"
          href={bookPath(book.id)}
        />
        <Text type="label" maxLines={1} hasTruncateTooltip={false} className="reader-title">
          {book.title}
        </Text>
        <div className="reader-controls">
          <NumberInput
            label="Page"
            isLabelHidden
            size="sm"
            width={72}
            value={page}
            min={1}
            max={Math.max(1, pages)}
            isIntegerOnly
            isDisabled={!isReady}
            onChange={next =>
              withViewer(viewer => {
                viewer.currentPageNumber = Math.min(Math.max(1, Math.round(next)), viewer.pagesCount);
              })
            }
          />
          <Text type="supporting" className="reader-page-count">
            / {pages || "–"}
          </Text>
          <IconButton
            label="Zoom out"
            tooltip="Zoom out"
            icon={<Icon icon={ZoomOut} />}
            variant="ghost"
            size="md"
            isDisabled={!isReady}
            onClick={() => withViewer(viewer => viewer.decreaseScale())}
          />
          <IconButton
            label="Zoom in"
            tooltip="Zoom in"
            icon={<Icon icon={ZoomIn} />}
            variant="ghost"
            size="md"
            isDisabled={!isReady}
            onClick={() => withViewer(viewer => viewer.increaseScale())}
          />
          <IconButton
            label="Fit to width"
            tooltip="Fit to width"
            icon={<Icon icon={MoveHorizontal} />}
            variant="ghost"
            size="md"
            isDisabled={!isReady}
            onClick={() =>
              withViewer(viewer => {
                viewer.currentScaleValue = FIT_WIDTH_SCALE;
              })
            }
          />
        </div>
      </header>
      <div className="reader-stage" ref={stageRef}>
        {phase === "loading" ? (
          <div className="reader-status">
            <ProgressBar label="Opening book" isLabelHidden isIndeterminate />
          </div>
        ) : null}
        {phase === "error" ? (
          <div className="reader-status reader-status-error">
            <EmptyState
              title="This book could not be opened"
              description="The file may be unavailable right now. You can download it instead."
              actions={<Button label="Download PDF" variant="primary" href={pdfUrl} target="_blank" rel="noopener noreferrer" />}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
