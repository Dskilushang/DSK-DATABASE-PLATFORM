import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { CreateOrganizationDto, CreateProjectDto } from "./organization.dto";

describe("organization and project request DTOs", () => {
  it("trims display names and accepts a normalized organization slug", async () => {
    const dto = plainToInstance(CreateOrganizationDto, {
      name: "  DSK Workspace  ",
      slug: "dsk-workspace",
    });

    expect(dto.name).toBe("DSK Workspace");
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it("rejects blank names and malformed organization slugs", async () => {
    const dto = plainToInstance(CreateOrganizationDto, {
      name: "   ",
      slug: "DSK Workspace",
    });

    const errors = await validate(dto);
    expect(errors.map(({ property }) => property).sort()).toEqual([
      "name",
      "slug",
    ]);
  });

  it("validates project names and URL-safe slugs", async () => {
    const valid = plainToInstance(CreateProjectDto, {
      name: "  Customer Database  ",
      slug: "customer-database",
    });
    const invalid = plainToInstance(CreateProjectDto, {
      name: "Customer Database",
      slug: "../other-tenant",
    });

    expect(valid.name).toBe("Customer Database");
    await expect(validate(valid)).resolves.toHaveLength(0);
    expect((await validate(invalid)).map(({ property }) => property)).toEqual([
      "slug",
    ]);
  });
});
