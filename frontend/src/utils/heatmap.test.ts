import { describe, expect, it } from "vitest";
import { getRoadEntityIconKey, viridisCellStyle } from "./heatmap";

describe("Viridis heatmap scale and contrast", () => {
  it("maps zero to dark purple with white text and max to bright yellow with dark text", () => {
    const low = viridisCellStyle(0, 342);
    expect(low.backgroundColor).toBe("rgb(68, 1, 84)");
    expect(low.color).toBe("#ffffff");

    const high = viridisCellStyle(342, 342);
    expect(high.backgroundColor).toBe("rgb(253, 231, 37)");
    expect(high.color).toBe("#0f172a");
  });

  it("handles zero maxValue safely without NaN", () => {
    const zero = viridisCellStyle(0, 0);
    expect(zero.backgroundColor).toBe("rgb(68, 1, 84)");
    expect(zero.color).toBe("#ffffff");
  });

  it("clamps out-of-range values to [0, 1]", () => {
    expect(viridisCellStyle(-10, 100)).toEqual(viridisCellStyle(0, 100));
    expect(viridisCellStyle(250, 100)).toEqual(viridisCellStyle(100, 100));
  });
});

describe("Road entity icon key mapping", () => {
  it("maps all primary vehicle, road-user, and striking-object labels", () => {
    expect(getRoadEntityIconKey("Two Wheeler")).toBe("two-wheeler");
    expect(getRoadEntityIconKey("Car")).toBe("car");
    expect(getRoadEntityIconKey("Pedestrian")).toBe("pedestrian");
    expect(getRoadEntityIconKey("Bus")).toBe("bus");
    expect(getRoadEntityIconKey("SUV")).toBe("suv");
    expect(getRoadEntityIconKey("Auto Rickshaw")).toBe("auto-rickshaw");
    expect(getRoadEntityIconKey("Truck")).toBe("truck");
    expect(getRoadEntityIconKey("Lorry")).toBe("truck");
    expect(getRoadEntityIconKey("Van")).toBe("van");
    expect(getRoadEntityIconKey("Tractor")).toBe("tractor");
    expect(getRoadEntityIconKey("Bicycle")).toBe("bicycle");
    expect(getRoadEntityIconKey("Pick Up")).toBe("pickup");
    expect(getRoadEntityIconKey("Ambulance")).toBe("ambulance");
    expect(getRoadEntityIconKey("No other vehicle/object")).toBe("none");
    expect(getRoadEntityIconKey("Nil")).toBe("none");
    expect(getRoadEntityIconKey("Not specified")).toBe("none");
    expect(getRoadEntityIconKey("Unidentified")).toBe("unidentified");
    expect(getRoadEntityIconKey("Gorge")).toBe("gorge");
    expect(getRoadEntityIconKey("Divider")).toBe("divider");
    expect(getRoadEntityIconKey("Tree")).toBe("tree");
    expect(getRoadEntityIconKey("Pole")).toBe("pole");
    expect(getRoadEntityIconKey("Wall")).toBe("wall");
    expect(getRoadEntityIconKey("River")).toBe("water");
  });
});
