import { plainToInstance, type ClassConstructor } from 'class-transformer';

// Multipart, so the questions arrive as JSON text. Text that isn't JSON is
// left as it is and fails @IsArray.
export const dariJson = (
  kelas: ClassConstructor<object>,
  value: unknown,
): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return plainToInstance(kelas, JSON.parse(value) as object[]);
  } catch {
    return value;
  }
};
