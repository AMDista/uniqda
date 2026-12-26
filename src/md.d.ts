// O esbuild inclui os ficheiros Markdown como texto.
declare module "*.md" {
	const texto: string;
	export default texto;
}
