/**
 * Type definitions for computer vision detection overlays.
 * All inference (YOLO, InsightFace, Whisper) runs exclusively on the Python backend;
 * no model weights or simulated pipeline outputs are generated in the frontend.
 */

export interface YoloDetection {
  label: string;
  confidence: number;
  bbox: [number, number, number, number];
  category: 'person' | 'object' | 'aid' | 'medical';
}
