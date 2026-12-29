package br.achebook.tablet;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.util.Locale;

/** Empresta a outro aplicativo, só para leitura, o livro que a pessoa mandou abrir nele. */
public class ArquivoProvider extends ContentProvider {
  static File pasta(Context c) { return new File(c.getCacheDir(), "abrir"); }

  static File arquivo(Context c, String nome) throws FileNotFoundException {
    if (nome == null || nome.isEmpty() || nome.startsWith(".") || nome.contains("/") || nome.contains("\\")) throw new FileNotFoundException();
    return new File(pasta(c), nome);
  }

  @Override public boolean onCreate() { return true; }

  @Override
  public ParcelFileDescriptor openFile(Uri u, String modo) throws FileNotFoundException {
    if (!"r".equals(modo)) throw new SecurityException("Só leitura.");
    return ParcelFileDescriptor.open(arquivo(getContext(), u.getLastPathSegment()), ParcelFileDescriptor.MODE_READ_ONLY);
  }

  @Override
  public Cursor query(Uri u, String[] colunas, String q, String[] args, String ordem) {
    MatrixCursor c = new MatrixCursor(new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
    try { File f = arquivo(getContext(), u.getLastPathSegment()); c.addRow(new Object[] {f.getName(), f.length()}); } catch (FileNotFoundException e) { /* vazio */ }
    return c;
  }

  @Override
  public String getType(Uri u) {
    String n = String.valueOf(u.getLastPathSegment());
    String t = MimeTypeMap.getSingleton().getMimeTypeFromExtension(n.substring(n.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
    return t == null ? "application/octet-stream" : t;
  }

  @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException(); }
  @Override public int delete(Uri u, String q, String[] a) { throw new UnsupportedOperationException(); }
  @Override public int update(Uri u, ContentValues v, String q, String[] a) { throw new UnsupportedOperationException(); }
}
