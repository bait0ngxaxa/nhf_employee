const CONNECTION_ERROR_MESSAGE = "ไม่สามารถเชื่อมต่อได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่";

/** Like `fetch`, with a Thai message in place of the browser's English text when no answer arrives. */
export async function fetchWithConnectionMessage(input: string, init?: RequestInit): Promise<Response> {
    try {
        return await fetch(input, init);
    } catch (error) {
        throw init?.signal?.aborted ? error : new Error(CONNECTION_ERROR_MESSAGE);
    }
}
