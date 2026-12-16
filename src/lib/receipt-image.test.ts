import { MIN_WIDTH, targetSize } from "@/lib/receipt-image";

test("a narrow picture is enlarged to 800 wide and a wide one is left alone", () => {
  expect(MIN_WIDTH).toBe(800);
  expect(targetSize(400, 600)).toEqual({ width: 800, height: 1200 });
  expect(targetSize(200, 300)).toEqual({ width: 800, height: 1200 });
  expect(targetSize(500, 500)).toEqual({ width: 800, height: 800 });
  expect(targetSize(800, 1000)).toEqual({ width: 800, height: 1000 });
  expect(targetSize(1200, 3000)).toEqual({ width: 1200, height: 3000 });
});
