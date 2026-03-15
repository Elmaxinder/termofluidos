import { GoogleGenAI, Type } from "@google/genai";
import { Question, Topic } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export async function generateQuestions(topic: Topic, level: number): Promise<Question[]> {
  const model = ai.models.generateContent({
    model: "gemini-3-flash-preview",
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            text: { type: Type.STRING },
            type: { type: Type.STRING, enum: ["multiple-choice", "numeric"] },
            options: { 
              type: Type.ARRAY, 
              items: { type: Type.STRING },
              description: "Only for multiple-choice questions"
            },
            correctAnswer: { type: Type.STRING, description: "The correct option text or the numeric value as string" },
            explanation: { type: Type.STRING },
            bookReference: { type: Type.STRING, description: "Book and chapter reference" }
          },
          required: ["text", "type", "correctAnswer", "explanation", "bookReference"]
        }
      },
      systemInstruction: `Eres un profesor experto en Termodinámica y Termofluidos. 
      Tu objetivo es enseñar desde lo más básico (Nivel 1) hasta lo más avanzado (Nivel 15).
      
      Genera 5 preguntas para el tema: ${topic} y nivel: ${level}.
      
      Dificultad por niveles:
      - Niveles 1-3: Conceptos fundamentales, definiciones, unidades, leyes cero.
      - Niveles 4-7: Primera ley, procesos, sustancias puras, tablas de vapor.
      - Niveles 8-11: Segunda ley, entropía, ciclos de potencia (Otto, Diesel, Rankine).
      - Niveles 12-15: Exergía, psicrometría, combustión, flujo compresible, transferencia de calor avanzada.
      
      Para Termofluidos:
      - Niveles 1-5: Propiedades de fluidos, estática, presión.
      - Niveles 6-10: Bernoulli, conservación de masa y energía, tuberías.
      - Niveles 11-15: Capa límite, flujo externo, turbulencia, máquinas hidráulicas.
      
      Las preguntas deben ser desafiantes pero educativas. 
      Incluye siempre una referencia a un libro clásico (ej. Cengel, Moran-Shapiro, White).
      La explicación debe ser detallada y paso a paso si es un ejercicio numérico.`
    },
    contents: `Genera 5 preguntas de nivel ${level} sobre ${topic}.`
  });

  const response = await model;
  try {
    const questions = JSON.parse(response.text || "[]");
    return questions.map((q: any, index: number) => ({
      ...q,
      id: `${topic}-${level}-${index}`
    }));
  } catch (e) {
    console.error("Error parsing AI response", e);
    return [];
  }
}
