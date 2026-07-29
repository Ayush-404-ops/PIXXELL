"use client";

import React, { useState, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Wand2, Loader2, AlertTriangle } from "lucide-react";
import { useCanvas } from "@/context/context";
import { FabricImage } from "fabric";

export function SketchToImage({ project }) {
    const { canvasEditor, setProcessingMessage } = useCanvas();
    const [prompt, setPrompt] = useState("");
    const [editMode, setEditMode] = useState("object_edit");
    const [isProcessing, setIsProcessing] = useState(false);

    // Execute prompt edit
    const handleGenerate = async () => {
        if (!prompt.trim()) {
            alert("Please enter an edit prompt.");
            return;
        }

        setIsProcessing(true);
        setProcessingMessage("Applying prompt to the image...");

        try {
            const currentZoom = canvasEditor.getZoom();
            canvasEditor.setZoom(1);
            canvasEditor.setDimensions({
                width: project.width,
                height: project.height,
            });

            const canvasImage = canvasEditor.toDataURL({ format: "png", quality: 1 });

            canvasEditor.setZoom(currentZoom);
            canvasEditor.setDimensions({
                width: project.width * currentZoom,
                height: project.height * currentZoom,
            });

            // Send to ComfyUI as image-to-image so the original composition stays intact.
            const response = await fetch("/api/comfyui", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "img2img",
                    image: canvasImage,
                    editMode,
                    prompt: prompt || "realistic object matching the sketch shape, high quality, detailed",
                    negativePrompt: "blurry, distorted, low quality, artifacts",
                }),
            });

            const result = await response.json();
            if (!result.success) throw new Error(result.error);

            // Load result
            const resultImage = await FabricImage.fromURL(result.image, {
                crossOrigin: "anonymous",
            });

            const mainImage = canvasEditor.getObjects().find((obj) => obj.type === "image");
            if (mainImage) {
                const displayedWidth = mainImage.getScaledWidth();
                const displayedHeight = mainImage.getScaledHeight();
                const props = {
                    left: mainImage.left,
                    top: mainImage.top,
                    originX: mainImage.originX,
                    originY: mainImage.originY,
                };
                canvasEditor.remove(mainImage);
                resultImage.set({
                    ...props,
                    scaleX: displayedWidth / resultImage.width,
                    scaleY: displayedHeight / resultImage.height,
                    selectable: true,
                    evented: true,
                });
            }

            canvasEditor.add(resultImage);
            canvasEditor.setActiveObject(resultImage);
            canvasEditor.requestRenderAll();
        } catch (error) {
            console.error("Sketch-to-image error:", error);
            alert(`Generation failed: ${error.message}`);
        } finally {
            setIsProcessing(false);
            setProcessingMessage(null);
        }
    };

    if (!canvasEditor) {
        return <div className="p-4 text-white/70 text-sm">Canvas not ready</div>;
    }

    const mainImage = canvasEditor.getObjects().find((obj) => obj.type === "image");
    if (!mainImage) {
        return (
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-4">
                <div className="flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-amber-400 mt-0.5" />
                    <div>
                        <h3 className="text-amber-400 font-medium mb-1">No Image</h3>
                        <p className="text-amber-300/80 text-sm">Add an image first.</p>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* Prompt */}
            <div className="space-y-2">
                <label className="text-sm font-medium text-white">
                    What should AI do?
                </label>
                <div className="grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        onClick={() => setEditMode("object_edit")}
                        className={`rounded-lg border p-3 text-left transition-all ${editMode === "object_edit"
                            ? "border-cyan-400 bg-cyan-500/10"
                            : "border-white/10 bg-slate-700/30 hover:border-white/20"
                            }`}
                    >
                        <div className="text-xs font-medium text-white">Object-Level Edit</div>
                        <p className="mt-1 text-[10px] text-white/50">
                            Change a specific object while preserving the scene.
                        </p>
                    </button>
                    <button
                        type="button"
                        onClick={() => setEditMode("object_insert")}
                        className={`rounded-lg border p-3 text-left transition-all ${editMode === "object_insert"
                            ? "border-cyan-400 bg-cyan-500/10"
                            : "border-white/10 bg-slate-700/30 hover:border-white/20"
                            }`}
                    >
                        <div className="text-xs font-medium text-white">Object Fusion</div>
                        <p className="mt-1 text-[10px] text-white/50">
                            Add a new object that blends into the scene.
                        </p>
                    </button>
                </div>
                <Input
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder={
                        editMode === "object_insert"
                            ? "e.g., add a bicycle near the tree, place a lamp on the left side..."
                            : "e.g., change the shirt to black, replace the sky with a sunset..."
                    }
                    className="bg-slate-700/50 border-white/10 text-white text-sm"
                />
                <p className="text-xs text-white/40">
                    {editMode === "object_insert"
                        ? "Describe the object to add and where it should appear."
                        : "Describe the object to change and keep the rest of the image intact."}
                </p>
            </div>

            {/* Generate */}
            <Button
                onClick={handleGenerate}
                disabled={isProcessing}
                className="w-full bg-gradient-to-r from-purple-500 to-pink-600 hover:from-purple-600 hover:to-pink-700 text-white font-medium py-5"
            >
                {isProcessing ? (
                    <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Generating...
                    </>
                ) : (
                    <>
                        <Wand2 className="h-4 w-4 mr-2" />
                        {editMode === "object_insert" ? "Insert Object" : "Edit Object"}
                    </>
                )}
            </Button>

            <div className="bg-slate-700/20 rounded-lg p-3">
                <p className="text-xs text-white/50">
                    <strong className="text-white/70">Tip:</strong> Use Object-Level Edit for changes like color, clothing, or replacing an existing item. Use Object Fusion to add a new object that matches the scene lighting, perspective, and scale.
                </p>
            </div>
        </div>
    );
}
