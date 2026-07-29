"use client";

import React, { useState, useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Paintbrush,
    Sparkles,
    Play,
    Trash2,
    Plus,
    Loader2,
    Mic,
    MicOff,
    MousePointer,
    Undo2,
    X,
} from "lucide-react";
import { useCanvas } from "@/context/context";
import { FabricImage, PencilBrush } from "fabric";

const ZONE_COLORS = [
    { name: "Red", hex: "#ef4444", rgba: "rgba(239, 68, 68, 0.4)" },
    { name: "Blue", hex: "#3b82f6", rgba: "rgba(59, 130, 246, 0.4)" },
    { name: "Green", hex: "#22c55e", rgba: "rgba(34, 197, 94, 0.4)" },
    { name: "Purple", hex: "#a855f7", rgba: "rgba(168, 85, 247, 0.4)" },
    { name: "Orange", hex: "#f97316", rgba: "rgba(249, 115, 22, 0.4)" },
    { name: "Teal", hex: "#14b8a6", rgba: "rgba(20, 184, 166, 0.4)" },
];

let zoneIdCounter = 0;

export function ZoneEditor({ project }) {
    const { canvasEditor, setProcessingMessage } = useCanvas();
    const [zones, setZones] = useState([]);
    const [activeZoneId, setActiveZoneId] = useState(null);
    const [isDrawing, setIsDrawing] = useState(false);
    const [brushSize, setBrushSize] = useState(25);
    const [globalPrompt, setGlobalPrompt] = useState("");
    const [isProcessing, setIsProcessing] = useState(false);
    const [, forceZoneRefresh] = useState(0);
    const zonePathsRef = useRef({});

    // Initialize brush on canvas
    const setupBrush = useCallback(
        (color) => {
            if (!canvasEditor) return;
            // Ensure brush exists
            if (!canvasEditor.freeDrawingBrush) {
                canvasEditor.freeDrawingBrush = new PencilBrush(canvasEditor);
            }
            canvasEditor.freeDrawingBrush.color = color.rgba;
            canvasEditor.freeDrawingBrush.width = brushSize;
            canvasEditor.freeDrawingBrush.shadow = null;
            canvasEditor.isDrawingMode = true;
            canvasEditor.selection = false;
            setIsDrawing(true);
        },
        [canvasEditor, brushSize]
    );

    const stopDrawing = useCallback(() => {
        if (!canvasEditor) return;
        canvasEditor.isDrawingMode = false;
        canvasEditor.selection = true;
        setIsDrawing(false);
    }, [canvasEditor]);

    const undoLastStroke = useCallback(() => {
        if (!canvasEditor || !activeZoneId) return;

        const zonePaths = zonePathsRef.current[activeZoneId] || [];
        const lastPath = zonePaths.pop();
        if (!lastPath) return;

        canvasEditor.remove(lastPath);
        canvasEditor.requestRenderAll();
        forceZoneRefresh((value) => value + 1);
    }, [canvasEditor, activeZoneId]);

    // Create zone + activate brush
    const addZone = useCallback(() => {
        const color = ZONE_COLORS[zones.length % ZONE_COLORS.length];
        const zone = {
            id: `zone-${++zoneIdCounter}`,
            color,
            prompt: "",
            mode: "custom",
            type: "edit",
        };
        setZones((prev) => [...prev, zone]);
        setActiveZoneId(zone.id);
        zonePathsRef.current[zone.id] = [];
        setupBrush(color);
    }, [zones, setupBrush]);

    // Switch zone
    const selectZone = useCallback(
        (id) => {
            setActiveZoneId(id);
            const zone = zones.find((z) => z.id === id);
            if (zone) setupBrush(zone.color);
        },
        [zones, setupBrush]
    );

    // Delete zone
    const removeZone = useCallback(
        (id) => {
            (zonePathsRef.current[id] || []).forEach((p) => canvasEditor?.remove(p));
            delete zonePathsRef.current[id];
            setZones((prev) => prev.filter((z) => z.id !== id));
            if (activeZoneId === id) {
                setActiveZoneId(null);
                stopDrawing();
            }
            canvasEditor?.requestRenderAll();
        },
        [canvasEditor, activeZoneId, stopDrawing]
    );

    // Update zone field
    const updateZone = useCallback((id, field, value) => {
        setZones((prev) =>
            prev.map((z) => (z.id === id ? { ...z, [field]: value } : z))
        );
    }, []);

    // Track paths per zone
    useEffect(() => {
        if (!canvasEditor) return;
        const onPath = (e) => {
            if (activeZoneId && e.path) {
                e.path.zoneId = activeZoneId;
                e.path.selectable = false;
                e.path.evented = false;
                if (!zonePathsRef.current[activeZoneId])
                    zonePathsRef.current[activeZoneId] = [];
                zonePathsRef.current[activeZoneId].push(e.path);
                forceZoneRefresh((value) => value + 1);
            }
        };
        canvasEditor.on("path:created", onPath);
        return () => canvasEditor.off("path:created", onPath);
    }, [canvasEditor, activeZoneId]);

    // Live brush size update
    useEffect(() => {
        if (canvasEditor?.freeDrawingBrush && canvasEditor.isDrawingMode) {
            canvasEditor.freeDrawingBrush.width = brushSize;
        }
    }, [canvasEditor, brushSize]);

    // Clean up drawing mode when component unmounts or tool changes
    useEffect(() => {
        return () => {
            if (canvasEditor) {
                canvasEditor.isDrawingMode = false;
                canvasEditor.selection = true;
            }
        };
    }, [canvasEditor]);

    // Extract mask by rendering strokes as white lines on black background
    // This is the most reliable way to export drawn zones for inpainting
    const extractMask = useCallback(
        (zoneId) => {
            if (!canvasEditor || !project) return null;
            const paths = zonePathsRef.current[zoneId] || [];
            if (!paths.length) return null;

            const maskCanvas = document.createElement("canvas");
            maskCanvas.width = project.width;
            maskCanvas.height = project.height;
            const ctx = maskCanvas.getContext("2d");
            if (!ctx) return null;

            // Black background (preserve)
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);

            // Draw strokes as white lines
            ctx.strokeStyle = "#ffffff";
            ctx.fillStyle = "#ffffff";
            ctx.lineCap = "round";
            ctx.lineJoin = "round";

            paths.forEach((pathObj) => {
                if (!Array.isArray(pathObj.path) || pathObj.path.length === 0) return;

                const ox = pathObj.left || 0;
                const oy = pathObj.top || 0;
                const sx = pathObj.scaleX || 1;
                const sy = pathObj.scaleY || 1;
                const sw = Math.max(pathObj.strokeWidth || brushSize, 8);

                ctx.save();
                ctx.translate(ox, oy);
                ctx.scale(sx, sy);
                ctx.translate(-(pathObj.pathOffset?.x || 0), -(pathObj.pathOffset?.y || 0));
                ctx.lineWidth = sw;
                ctx.beginPath();

                pathObj.path.forEach((cmd, idx) => {
                    if (!cmd || !cmd.length) return;
                    const type = cmd[0];

                    if (type === "M") {
                        ctx.moveTo(cmd[1], cmd[2]);
                    } else if (type === "L") {
                        ctx.lineTo(cmd[1], cmd[2]);
                    } else if (type === "Q") {
                        ctx.quadraticCurveTo(cmd[1], cmd[2], cmd[3], cmd[4]);
                    } else if (type === "C") {
                        ctx.bezierCurveTo(cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]);
                    }
                });

                ctx.stroke();
                ctx.restore();
            });

            const mask = maskCanvas.toDataURL("image/png");

            console.log("[ZoneEditor] Mask extracted, length:", mask.length);
            return mask;
        },
        [canvasEditor, project, brushSize]
    );

    // Get canvas image — hide zone overlays, export at full resolution
    const getCanvasImage = useCallback(() => {
        if (!canvasEditor || !project) return null;

        const zoom = canvasEditor.getZoom();
        const allObjs = canvasEditor.getObjects();
        const zoneObjs = allObjs.filter((o) => o.zoneId);

        // Hide zone overlays
        zoneObjs.forEach((o) => { o.visible = false; });

        // Export at full image resolution
        canvasEditor.setZoom(1);
        canvasEditor.setDimensions(
            { width: project.width, height: project.height },
            { backstoreOnly: false }
        );
        canvasEditor.requestRenderAll();
        const url = canvasEditor.toDataURL({ format: "png", quality: 1 });

        // Restore
        zoneObjs.forEach((o) => { o.visible = true; });
        canvasEditor.setZoom(zoom);
        canvasEditor.setDimensions(
            { width: project.width * zoom, height: project.height * zoom },
            { backstoreOnly: false }
        );
        canvasEditor.requestRenderAll();

        console.log("[ZoneEditor] Canvas image extracted, length:", url.length);
        return url;
    }, [canvasEditor, project]);

    // Execute
    const handleExecute = async () => {
        const valid = zones.filter(
            (z) => (zonePathsRef.current[z.id] || []).length > 0
        );
        // console.log("valid check");
        if (!valid.length) return;
        // console.log("valid");

        setIsProcessing(true);
        setProcessingMessage?.("Processing zones...");
        stopDrawing();

        try {
            const image = getCanvasImage();
            console.log("[ZoneEditor] Canvas image extracted, length:", image?.length);

            const zoneData = valid.map((z) => ({
                id: z.id,
                mask: extractMask(z.id),
                prompt: z.prompt,
                mode: z.mode,
                type: z.type,
            }));
            console.log("[ZoneEditor] Zones prepared:", zoneData.length);

            // // DEBUG: Open mask in new tab so we can visually verify
            // if (zoneData[0]?.mask) {
            //     const debugWin = window.open();
            //     if (debugWin) {
            //         debugWin.document.write(`
            //             <html><body style="background:#333;color:#fff;font-family:monospace;padding:20px">
            //             <h3>DEBUG: Mask being sent to ComfyUI</h3>
            //             <p>White areas = AI will edit here. Black areas = keep unchanged.</p>
            //             <img src="${zoneData[0].mask}" style="max-width:100%;border:2px solid red"/>
            //             <h3>Original Image (being sent)</h3>
            //             <img src="${image}" style="max-width:100%;border:2px solid green"/>
            //             </body></html>
            //         `);
            //     }
            // }

            console.log("[ZoneEditor] Sending to /api/comfyui...");
            const res = await fetch("/api/comfyui", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "process_zones",
                    image,
                    zones: zoneData,
                    globalPrompt,
                }),
            });

            console.log("[ZoneEditor] Response status:", res.status);
            const result = await res.json();
            console.log("[ZoneEditor] Response:", {
                success: result.success,
                error: result.error,
                imageLength: result.image?.length,
            });

            if (!result.success) throw new Error(result.error || "Unknown error");
            if (!result.image) throw new Error("No image in response");

            // Apply result
            console.log("[ZoneEditor] Loading result image into canvas...");
            const img = await FabricImage.fromURL(result.image, {
                crossOrigin: "anonymous",
            });
            console.log("[ZoneEditor] FabricImage created:", img.width, "x", img.height);

            const main = canvasEditor.getObjects().find((o) => o.type === "image");
            if (main) {
                const displayedWidth = main.getScaledWidth();
                const displayedHeight = main.getScaledHeight();
                img.set({
                    left: main.left,
                    top: main.top,
                    originX: main.originX,
                    originY: main.originY,
                    scaleX: displayedWidth / img.width,
                    scaleY: displayedHeight / img.height,
                    selectable: true,
                    evented: true,
                });
                canvasEditor.remove(main);
            }
            // Remove zone overlays
            canvasEditor
                .getObjects()
                .filter((o) => o.zoneId)
                .forEach((o) => canvasEditor.remove(o));
            canvasEditor.add(img);
            canvasEditor.requestRenderAll();
            console.log("[ZoneEditor] Result applied to canvas!");

            zonePathsRef.current = {};
            setZones([]);
            setActiveZoneId(null);
        } catch (err) {
            console.error("[ZoneEditor] Execute error:", err);
            alert("Processing failed: " + err.message);
        } finally {
            setIsProcessing(false);
            setProcessingMessage?.(null);
        }
    };

    if (!canvasEditor) return null;

    return (
        <div className="space-y-3 text-sm">
            {/* Global prompt — compact */}
            <Input
                value={globalPrompt}
                onChange={(e) => setGlobalPrompt(e.target.value)}
                placeholder="Global style (optional)..."
                className="bg-white/5 border-white/10 text-white text-xs h-8"
            />

            {/* Toolbar row */}
            <div className="flex items-center gap-1.5">
                <Button
                    size="sm"
                    onClick={addZone}
                    className="flex-1 h-8 text-xs bg-cyan-600 hover:bg-cyan-700"
                >
                    <Plus className="h-3 w-3 mr-1" /> New Zone
                </Button>
                <Button
                    size="sm"
                    variant="outline"
                    onClick={undoLastStroke}
                    disabled={!activeZoneId || !(zonePathsRef.current[activeZoneId] || []).length}
                    className="h-8 text-xs border-white/20"
                >
                    <Undo2 className="h-3 w-3 mr-1" /> Undo
                </Button>
                {isDrawing ? (
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={stopDrawing}
                        className="h-8 text-xs border-white/20"
                    >
                        <MousePointer className="h-3 w-3 mr-1" /> Select
                    </Button>
                ) : activeZoneId ? (
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                            const z = zones.find((z) => z.id === activeZoneId);
                            if (z) setupBrush(z.color);
                        }}
                        className="h-8 text-xs border-cyan-500/30 text-cyan-400"
                    >
                        <Paintbrush className="h-3 w-3 mr-1" /> Draw
                    </Button>
                ) : null}
            </div>

            {/* Brush size — only when drawing */}
            {isDrawing && (
                <div className="flex items-center gap-2">
                    <span className="text-[10px] text-white/50 w-8">{brushSize}px</span>
                    <input
                        type="range"
                        min="5"
                        max="80"
                        value={brushSize}
                        onChange={(e) => setBrushSize(parseInt(e.target.value))}
                        className="flex-1 h-1 rounded-full appearance-none bg-slate-600 accent-cyan-400"
                    />
                </div>
            )}

            {/* Zone list */}
            {zones.map((zone) => {
                const active = zone.id === activeZoneId;
                const strokes = (zonePathsRef.current[zone.id] || []).length;

                return (
                    <div
                        key={zone.id}
                        onClick={() => selectZone(zone.id)}
                        className={`rounded-lg border p-2.5 cursor-pointer transition-all space-y-2 ${active
                            ? "border-white/25 bg-white/5"
                            : "border-white/8 bg-white/[0.02] hover:bg-white/[0.04]"
                            }`}
                    >
                        {/* Zone header */}
                        <div className="flex items-center gap-2">
                            <div
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: zone.color.hex }}
                            />
                            <span className="text-xs text-white/70 flex-1">
                                Zone {zone.id.split("-")[1]}
                                {strokes > 0 && (
                                    <span className="text-white/30 ml-1">· {strokes}</span>
                                )}
                            </span>

                            {/* Type pills */}
                            <div className="flex gap-0.5">
                                {["edit", "remove", "generate"].map((t) => (
                                    <button
                                        key={t}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            updateZone(zone.id, "type", t);
                                        }}
                                        className={`text-[10px] px-1.5 py-0.5 rounded transition-all capitalize ${zone.type === t
                                            ? "bg-cyan-500/20 text-cyan-300"
                                            : "text-white/30 hover:text-white/50"
                                            }`}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>

                            <button
                                onClick={(e) => {
                                    e.stopPropagation();
                                    removeZone(zone.id);
                                }}
                                className="text-white/20 hover:text-red-400 transition-colors"
                            >
                                <X className="h-3 w-3" />
                            </button>
                        </div>

                        {/* Prompt mode + input */}
                        <div className="flex gap-0.5">
                            {[
                                { m: "custom", l: "Prompt" },
                                { m: "imagine", l: "✨ Auto" },
                                { m: "global_fallback", l: "Global" },
                            ].map(({ m, l }) => (
                                <button
                                    key={m}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        updateZone(zone.id, "mode", m);
                                    }}
                                    className={`text-[10px] flex-1 py-1 rounded transition-all ${zone.mode === m
                                        ? m === "imagine"
                                            ? "bg-purple-500/20 text-purple-300"
                                            : "bg-cyan-500/20 text-cyan-300"
                                        : "text-white/30 hover:text-white/50"
                                        }`}
                                >
                                    {l}
                                </button>
                            ))}
                        </div>

                        {zone.mode === "custom" && (
                            <Input
                                value={zone.prompt || ""}
                                onChange={(e) => {
                                    e.stopPropagation();
                                    updateZone(zone.id, "prompt", e.target.value);
                                }}
                                onClick={(e) => e.stopPropagation()}
                                placeholder={
                                    zone.type === "remove"
                                        ? "Auto-removes cleanly"
                                        : "What should AI do here..."
                                }
                                className="bg-white/5 border-white/10 text-white text-xs h-7"
                            />
                        )}

                        {zone.mode === "imagine" && (
                            <p className="text-[10px] text-purple-300/60">
                                AI auto-detects what fits here
                            </p>
                        )}
                    </div>
                );
            })}

            {/* Execute */}
            {zones.length > 0 && (
                <Button
                    onClick={handleExecute}
                    disabled={isProcessing}
                    className="w-full bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-600 hover:to-blue-700 text-white font-medium h-10"
                >
                    {isProcessing ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                        <Play className="h-4 w-4 mr-2" />
                    )}
                    {isProcessing
                        ? "Processing..."
                        : `Execute ${zones.length} Zone${zones.length > 1 ? "s" : ""}`}
                </Button>
            )}

            {/* Empty state — minimal */}
            {zones.length === 0 && (
                <div className="text-center py-8 text-white/20 text-xs">
                    <Paintbrush className="h-6 w-6 mx-auto mb-2 opacity-40" />
                    Add a zone and brush over areas to edit
                </div>
            )}
        </div>
    );
}
